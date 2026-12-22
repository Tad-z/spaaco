#!/usr/bin/env tsx
/**
 * The four role accounts of the new sign-in (ADR-161): `admin`,
 * `business_dev`, `coo` and `hr`, each on the role of the same job (ADR-147).
 *
 * Idempotent. An account that exists is left alone, except that an old
 * `editor` account becomes `business_dev` when there is none yet. An account
 * it creates gets the one-time password from its variable (ADMIN_TEMP_PASSWORD,
 * BUSINESS_DEV_TEMP_PASSWORD, COO_TEMP_PASSWORD, HR_TEMP_PASSWORD) and must
 * choose its own at first sign-in; with the variable unset it is skipped.
 *
 *   npm run db:setup-role-accounts
 *   npm run db:setup-role-accounts -- --reset hr   # a new one-time password for hr
 *
 * Passwords are never logged.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { User } from '../src/models/index.js';
import { hashPassword, setTemporaryPassword } from '../src/services/password.service.js';
import type { Types } from 'mongoose';

export interface TempPasswords {
  readonly ADMIN_TEMP_PASSWORD?: string | undefined;
  readonly BUSINESS_DEV_TEMP_PASSWORD?: string | undefined;
  readonly COO_TEMP_PASSWORD?: string | undefined;
  readonly HR_TEMP_PASSWORD?: string | undefined;
}

const ACCOUNTS = [
  { username: 'admin', name: 'IT Manager', role: 'super_admin', variable: 'ADMIN_TEMP_PASSWORD' },
  {
    username: 'business_dev',
    name: 'Business Development',
    role: 'business_dev',
    variable: 'BUSINESS_DEV_TEMP_PASSWORD',
  },
  { username: 'coo', name: 'COO', role: 'coo', variable: 'COO_TEMP_PASSWORD' },
  { username: 'hr', name: 'HR', role: 'hr', variable: 'HR_TEMP_PASSWORD' },
] as const;

const MIN_LENGTH = 12;

export interface SetupResult {
  readonly created: string[];
  readonly renamed: string[];
  readonly reset: string[];
  readonly skipped: string[];
}

const usable = (value: string | undefined): value is string =>
  typeof value === 'string' && value.trim().length >= MIN_LENGTH;

export async function setupRoleAccounts(
  passwords: TempPasswords,
  resetUsername?: string
): Promise<SetupResult> {
  const result: SetupResult = { created: [], renamed: [], reset: [], skipped: [] };

  if (
    !(await User.exists({ username: 'business_dev' })) &&
    (await User.exists({ username: 'editor' }))
  ) {
    await User.updateOne(
      { username: 'editor' },
      { username: 'business_dev', role: 'business_dev' }
    );
    result.renamed.push('editor → business_dev');
  }

  for (const account of ACCOUNTS) {
    const password = passwords[account.variable];
    const existing = await User.findOne({ username: account.username })
      .select('_id')
      .lean<{ _id: Types.ObjectId } | null>();

    if (existing && resetUsername === account.username) {
      if (!usable(password)) {
        result.skipped.push(`${account.username} (${account.variable} is unset or short)`);
        continue;
      }
      await setTemporaryPassword(existing._id, password);
      result.reset.push(account.username);
      continue;
    }
    if (existing) continue;

    if (!usable(password)) {
      result.skipped.push(`${account.username} (${account.variable} is unset or short)`);
      continue;
    }
    await User.create({
      username: account.username,
      name: account.name,
      email: null,
      passwordHash: await hashPassword(password),
      role: account.role,
      mustChangePassword: true,
    });
    result.created.push(account.username);
  }

  return result;
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const flag = process.argv.indexOf('--reset');
  const resetUsername = flag === -1 ? undefined : process.argv[flag + 1];

  connectDatabase()
    .then(() => setupRoleAccounts(config, resetUsername))
    .then(async (result) => {
      logger.info(result, 'role accounts set up');
      if (result.skipped.length > 0) logger.warn({ skipped: result.skipped }, 'not done');
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to set up the role accounts');
      process.exit(1);
    });
}
