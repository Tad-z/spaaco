#!/usr/bin/env tsx
/**
 * Round 4 settings clean-up (ADR-150, ADR-152): bookings became enquiries, so
 * the routing list `notifications.bookingsByOffice` is renamed
 * `enquiriesByOffice` (keeping the firm's choices), and the review routing
 * `notifications.reviews` is dropped. Idempotent; run once per environment.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { Settings } from '../src/models/index.js';

export async function migrateRound4Settings(): Promise<{ renamed: number; dropped: number }> {
  const renamed = await Settings.collection.updateMany(
    {
      'notifications.bookingsByOffice': { $exists: true },
      'notifications.enquiriesByOffice.0': { $exists: false },
    },
    {
      $rename: { 'notifications.bookingsByOffice': 'notifications.enquiriesByOffice' },
    }
  );
  const dropped = await Settings.collection.updateMany(
    {
      $or: [
        { 'notifications.bookingsByOffice': { $exists: true } },
        { 'notifications.reviews': { $exists: true } },
      ],
    },
    { $unset: { 'notifications.bookingsByOffice': '', 'notifications.reviews': '' } }
  );
  return { renamed: renamed.modifiedCount, dropped: dropped.modifiedCount };
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  connectDatabase()
    .then(migrateRound4Settings)
    .then(async (result) => {
      logger.info(result, 'round 4 settings migrated');
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to migrate round 4 settings');
      process.exit(1);
    });
}
