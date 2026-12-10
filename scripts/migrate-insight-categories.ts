#!/usr/bin/env tsx
/**
 * Seeds the editable insight categories with the six the site had as a fixed
 * list (ADR-092): Firm News, Articles, Insights, Regulatory Updates, Events and
 * Pro Bono & Community Commitment, under the keys posts already carry.
 *
 * Idempotent: a category already stored is left as the firm has it, and a
 * second run changes nothing. Posts are untouched, since they keep their keys.
 * Run once per environment after deploying A3. Until it runs the site serves
 * the same six from code, and the admin category list seeds them itself the
 * first time it is opened, so nothing breaks in between.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { ensureDefaultCategories } from '../src/services/insight-category.service.js';

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  connectDatabase()
    .then(ensureDefaultCategories)
    .then(async (result) => {
      logger.info(result, 'insight categories migrated');
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to migrate insight categories');
      process.exit(1);
    });
}
