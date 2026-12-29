#!/usr/bin/env tsx
/**
 * A starting version for everything published that has no history (ADR-164).
 *
 * Version history keeps every publish (ADR-076), but the imported posts and
 * the launch content were never published through it, so the first edit left
 * nothing to restore. This records the live record as version 1, dated when
 * it went live, for each published content item, page, legal page and the
 * site settings that has no version yet. Dry run by default; `--apply` writes.
 * Idempotent.
 *
 *   npm run db:baseline-versions [-- --apply]
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import type { Model } from 'mongoose';
import { ADMIN_COLLECTIONS, CONTENT_COLLECTIONS } from '../src/constants/content-collections.js';
import { PAGE_KEYS } from '../src/constants/enums.js';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { LegalPage, Version } from '../src/models/index.js';
import { contentSnapshot } from '../src/services/content-draft.service.js';
import type { ContentDoc } from '../src/services/content.service.js';
import {
  legalPageConfig,
  pageConfig,
  settingsConfig,
  type SingletonConfig,
} from '../src/services/singleton.service.js';
import { recordVersion } from '../src/services/version.service.js';

const NOTE = 'Starting version';

interface Candidate {
  readonly entity: string;
  readonly key: string;
  readonly data: Record<string, unknown>;
}

const wentLive = (data: Record<string, unknown>): Date => {
  const at = data.publishedAt ?? data.updatedAt;
  return at instanceof Date ? at : new Date();
};

async function candidates(): Promise<Candidate[]> {
  const found: Candidate[] = [];

  for (const collection of ADMIN_COLLECTIONS) {
    const model = mongoose.model(CONTENT_COLLECTIONS[collection].model) as Model<unknown>;
    const docs = await model.find({ status: 'published' }).lean<ContentDoc[]>();
    for (const doc of docs) {
      found.push({ entity: collection, key: String(doc._id), data: contentSnapshot(doc) });
    }
  }

  const legal = await LegalPage.find({ status: 'published' })
    .select('key')
    .lean<{ key: string }[]>();
  const singletons: SingletonConfig[] = [
    ...PAGE_KEYS.values.map(pageConfig),
    ...legal.map((doc) => legalPageConfig(doc.key)),
    settingsConfig(),
  ];
  for (const config of singletons) {
    const live = await config.model.findOne(config.filter).lean<Record<string, unknown> | null>();
    if (live) found.push({ entity: config.draft.entity, key: config.draft.key, data: live });
  }

  return found;
}

export async function baselineVersions(apply: boolean): Promise<{ added: number }> {
  const existing = await Version.find()
    .select('entity key')
    .lean<{ entity: string; key: string }[]>();
  const versioned = new Set(existing.map((doc) => `${doc.entity}:${doc.key}`));
  const missing = (await candidates()).filter(
    (item) => !versioned.has(`${item.entity}:${item.key}`)
  );

  if (apply) {
    for (const item of missing) {
      await recordVersion({ ...item, note: NOTE, publishedAt: wentLive(item.data) });
    }
  }
  return { added: missing.length };
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const apply = process.argv.includes('--apply');
  connectDatabase()
    .then(() => baselineVersions(apply))
    .then(async (result) => {
      logger.info(
        { ...result, dryRun: !apply },
        apply ? 'starting versions recorded' : 'dry run: these would be recorded (add --apply)'
      );
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to record starting versions');
      process.exit(1);
    });
}
