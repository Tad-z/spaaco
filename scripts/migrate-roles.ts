#!/usr/bin/env tsx
/**
 * Moves accounts from the ADR-043 roles to the design's (ADR-079):
 * admin → super_admin, editor → comms_editor, hr → hr, business_dev → intake.
 *
 * Idempotent: an account already on the new names is left alone, and a second
 * run changes nothing. Run once per environment after deploying A0.5; the
 * dashboard refuses nobody in between, because an unknown role key grants no
 * permissions rather than failing the request.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { User } from '../src/models/index.js';
import { LEGACY_ROLES } from '../src/constants/permissions.js';
import type { Types } from 'mongoose';

export async function migrateRoles(): Promise<{ updated: number }> {
  const legacy = Object.keys(LEGACY_ROLES).filter((key) => LEGACY_ROLES[key] !== key);
  const users = await User.find({ roles: { $in: legacy } })
    .select('_id roles')
    .lean<{ _id: Types.ObjectId; roles: string[] }[]>();

  for (const user of users) {
    const roles = [...new Set(user.roles.map((role) => LEGACY_ROLES[role] ?? role))];
    await User.updateOne({ _id: user._id }, { $set: { roles } });
  }

  return { updated: users.length };
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  connectDatabase()
    .then(migrateRoles)
    .then(async (result) => {
      logger.info(result, 'roles migrated');
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to migrate roles');
      process.exit(1);
    });
}
