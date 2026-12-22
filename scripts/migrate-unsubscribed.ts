#!/usr/bin/env tsx
/**
 * Unsubscribed people keep only a fingerprint (ADR-159): rebuilds the
 * subscriber indexes (the address is no longer on every record), then drops
 * the address, consent and IP hash from every unsubscribed record.
 * Idempotent; run once per environment after deploying it.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { NewsletterSubscriber } from '../src/models/index.js';
import { migrateUnsubscribed } from '../src/services/newsletter.service.js';

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  connectDatabase()
    .then(() => NewsletterSubscriber.syncIndexes())
    .then(migrateUnsubscribed)
    .then(async (result) => {
      logger.info(result, 'unsubscribed records reduced to fingerprints');
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to migrate unsubscribed records');
      process.exit(1);
    });
}
