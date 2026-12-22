#!/usr/bin/env tsx
/**
 * Moves accounts to the four roles of ADR-147, from the ADR-043 roles
 * (admin → super_admin, editor → business_dev) and from ADR-079's six
 * (comms_editor, reviewer, author and intake → business_dev; hr and
 * business_dev stay), and from a list of roles to exactly one (ADR-131): `roles: [x]` becomes
 * `role: x`. An account that held several keeps `super_admin` if it had it,
 * else its first, so nobody who could manage users loses that.
 *
 * The same run turns ADR-081's bell-and-email pairs in `notificationPreferences`
 * into ADR-131's four ticks: a kind stays on unless both channels were off,
 * and the kinds no longer offered are dropped.
 *
 * Idempotent: an account already on one new-named role is left alone, and a
 * second run changes nothing. Run once per environment after deploying; until
 * then an account without `role` is refused nothing it is not already
 * refused, because a missing role grants no permissions.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { User } from '../src/models/index.js';
import { LEGACY_ROLES } from '../src/constants/permissions.js';
import { NOTIFICATION_PREFERENCES } from '../src/constants/enums.js';
import type { Types } from 'mongoose';

interface StoredRoles {
  _id: Types.ObjectId;
  role?: unknown;
  roles?: unknown;
}

const mapped = (key: string): string => LEGACY_ROLES[key] ?? key;

/** The one role an account keeps, from what it has stored. */
function oneRole(user: StoredRoles): string | null {
  if (typeof user.role === 'string') return mapped(user.role);
  const list = Array.isArray(user.roles)
    ? user.roles.filter((key): key is string => typeof key === 'string').map(mapped)
    : [];
  return list.includes('super_admin') ? 'super_admin' : (list[0] ?? null);
}

export async function migrateRoles(): Promise<{ updated: number }> {
  const legacy = Object.keys(LEGACY_ROLES).filter((key) => LEGACY_ROLES[key] !== key);
  // The raw collection: the model no longer knows `roles`.
  const users = await User.collection
    .find<StoredRoles>(
      { $or: [{ roles: { $exists: true } }, { role: { $in: legacy } }] },
      { projection: { role: 1, roles: 1 } }
    )
    .toArray();

  let updated = 0;
  for (const user of users) {
    const role = oneRole(user);
    if (role === null) continue;
    await User.collection.updateOne({ _id: user._id }, { $set: { role }, $unset: { roles: '' } });
    updated += 1;
  }

  return { updated: updated + (await migratePreferences()) };
}

/** ADR-081's `{ bell, email }` per kind, to ADR-131's one tick per offered kind. */
async function migratePreferences(): Promise<number> {
  const users = await User.collection
    .find<{ _id: Types.ObjectId; notificationPreferences?: Record<string, unknown> }>(
      { notificationPreferences: { $type: 'object' } },
      { projection: { notificationPreferences: 1 } }
    )
    .toArray();

  let updated = 0;
  for (const user of users) {
    const stored = user.notificationPreferences ?? {};
    const keys = Object.keys(stored);
    const current =
      keys.every((key) => (NOTIFICATION_PREFERENCES as readonly string[]).includes(key)) &&
      keys.every((key) => typeof stored[key] === 'boolean');
    if (current) continue;

    const ticks = Object.fromEntries(
      NOTIFICATION_PREFERENCES.map((key) => {
        const value = stored[key];
        if (typeof value === 'boolean') return [key, value];
        const pair = (value ?? {}) as { bell?: unknown; email?: unknown };
        return [key, !(pair.bell === false && pair.email === false)];
      })
    );
    await User.collection.updateOne(
      { _id: user._id },
      { $set: { notificationPreferences: ticks } }
    );
    updated += 1;
  }
  return updated;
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
