#!/usr/bin/env tsx
/**
 * Moves the pro bono Insights posts, and the Lagos Food Bank draft, into
 * Responsible Business stories (ADR-124), as the dashboard's "Move from
 * Insights" does for one post: same text, photos, videos, date and slug; a
 * live post becomes a live story, its old address redirects, and it leaves
 * Insights.
 *
 * Dry run by default: it lists what it would move. `--apply` moves them.
 * Idempotent: a post whose slug is already a story is skipped, so a second
 * run changes nothing. Run once per environment after deploying A5.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Types } from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { Insight, Story } from '../src/models/index.js';
import { moveInsightToStory } from '../src/services/story-admin.service.js';

interface Row {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  status: string;
}

export async function moveCsrInsights(
  apply: boolean
): Promise<{ moved: string[]; skipped: string[] }> {
  const posts = await Insight.find({
    $or: [{ categories: 'pro_bono' }, { title: { $regex: /lagos food bank/i } }],
  })
    .select('slug title status')
    .lean<Row[]>();

  const moved: string[] = [];
  const skipped: string[] = [];

  for (const post of posts) {
    if (await Story.exists({ slug: post.slug })) {
      skipped.push(post.slug);
      continue;
    }
    if (apply) {
      await moveInsightToStory(
        post._id.toHexString(),
        { causes: [], partners: [], redirect: true, removeFromInsights: true },
        { roles: ['super_admin'] }
      );
    }
    moved.push(post.slug);
  }

  return { moved, skipped };
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const apply = process.argv.includes('--apply');
  connectDatabase()
    .then(() => moveCsrInsights(apply))
    .then(async (result) => {
      logger.info(
        { ...result, dryRun: !apply },
        apply ? 'CSR insights moved to stories' : 'dry run: these would move (add --apply)'
      );
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to move CSR insights');
      process.exit(1);
    });
}
