#!/usr/bin/env tsx
/**
 * Moves messages to M1's statuses (ADR-141): `in_review` becomes `new` and
 * `closed` becomes `handled`. Idempotent; run once per environment after
 * deploying A6.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { migrateMessageStatuses } from '../src/services/message-admin.service.js';

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  connectDatabase()
    .then(migrateMessageStatuses)
    .then(async (result) => {
      logger.info(result, 'message statuses migrated');
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to migrate message statuses');
      process.exit(1);
    });
}
