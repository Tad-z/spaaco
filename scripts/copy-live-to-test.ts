#!/usr/bin/env tsx
/**
 * Copies the live content into the test database (ADR-162), so the dev site
 * can be tested without touching the real website.
 *
 *   TEST_MONGODB_URI=<test database> npm run db:copy-live-to-test
 *
 * Reads from `MONGODB_URI` (live) and replaces the test database's content
 * with it. Personal data is never copied: messages, enquiries, subscribers,
 * privacy requests, the activity log, notifications and sign-ins are left out,
 * and the test database's own copies are emptied. The accounts are replaced by
 * the four role accounts (ADR-161), with the one-time passwords from
 * ADMIN_TEMP_PASSWORD, BUSINESS_DEV_TEMP_PASSWORD, COO_TEMP_PASSWORD and
 * HR_TEMP_PASSWORD. Run it again to refresh the test database.
 *
 * It refuses to run unless the test database is a different database whose
 * name contains "test", so it can never overwrite live.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import type { Connection } from 'mongoose';
import { config } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import '../src/models/index.js';
import { setupRoleAccounts, type SetupResult, type TempPasswords } from './setup-role-accounts.js';

/** Personal data, sign-ins and removed features: never copied, emptied on the test side. */
export const NOT_COPIED: readonly string[] = [
  'users',
  'refreshtokens',
  'accounttokens',
  'auditlogs',
  'notifications',
  'messages',
  'enquiries',
  'newslettersubscribers',
  'privacyrequests',
  'applications',
  'bookings',
  'bookinglawyers',
  'bookingsettings',
];

const BATCH = 500;

/**
 * `hosts/database`, enough to tell two databases apart. Parsed by hand: a
 * replica-set string lists several hosts, which `new URL` rejects.
 */
function databaseOf(uri: string): { where: string; name: string } {
  const rest = uri.replace(/^mongodb(\+srv)?:\/\//, '');
  const slash = rest.indexOf('/');
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  const path = slash === -1 ? '' : rest.slice(slash + 1);
  const hosts = authority
    .slice(authority.lastIndexOf('@') + 1)
    .toLowerCase()
    .split(',')
    .sort();
  const name = decodeURIComponent(path.split('?')[0] ?? '');
  return { where: `${hosts.join(',')}/${name}`, name };
}

export function assertSafeTarget(liveUri: string, testUri: string): void {
  const live = databaseOf(liveUri);
  const test = databaseOf(testUri);
  if (test.name === '' || !test.name.toLowerCase().includes('test')) {
    throw new Error('TEST_MONGODB_URI must name a database whose name contains "test"');
  }
  if (live.where === test.where) {
    throw new Error('TEST_MONGODB_URI is the live database; refusing to overwrite it');
  }
}

export interface CopyResult {
  readonly copied: Record<string, number>;
  readonly emptied: string[];
  readonly accounts: SetupResult;
}

/** Copies `source` into the default (test) connection, which must already be open. */
export async function copyLiveToTest(
  source: Connection,
  passwords: TempPasswords
): Promise<CopyResult> {
  const target = mongoose.connection;
  const copied: Record<string, number> = {};
  const emptied: string[] = [];

  const db = source.db;
  const targetDb = target.db;
  if (db === undefined || targetDb === undefined) throw new Error('database not connected');

  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  for (const { name } of collections) {
    if (name.startsWith('system.') || NOT_COPIED.includes(name)) continue;

    await targetDb.collection(name).deleteMany({});
    let count = 0;
    let batch: Record<string, unknown>[] = [];
    for await (const doc of db.collection(name).find({})) {
      batch.push(doc);
      if (batch.length === BATCH) {
        await targetDb.collection(name).insertMany(batch);
        count += batch.length;
        batch = [];
      }
    }
    if (batch.length > 0) {
      await targetDb.collection(name).insertMany(batch);
      count += batch.length;
    }
    copied[name] = count;
  }

  for (const name of NOT_COPIED) {
    const result = await targetDb.collection(name).deleteMany({});
    if (result.deletedCount > 0) emptied.push(name);
  }

  for (const name of mongoose.modelNames()) await mongoose.model(name).syncIndexes();

  const accounts = await setupRoleAccounts(passwords);
  return { copied, emptied, accounts };
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const testUri = process.env.TEST_MONGODB_URI ?? '';
  let source: Connection | undefined;

  Promise.resolve()
    .then(() => {
      if (testUri === '') throw new Error('Set TEST_MONGODB_URI to the test database');
      assertSafeTarget(config.MONGODB_URI, testUri);
    })
    .then(async () => {
      source = await mongoose.createConnection(config.MONGODB_URI).asPromise();
      await connectDatabase(testUri);
      return copyLiveToTest(source, config);
    })
    .then(async (result) => {
      logger.info(result, 'live content copied to the test database');
      await source?.close();
      await disconnectDatabase();
    })
    .catch(async (error: unknown) => {
      logger.fatal({ err: error }, 'failed to copy live to test');
      await source?.close();
      process.exit(1);
    });
}
