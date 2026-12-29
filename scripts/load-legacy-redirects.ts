#!/usr/bin/env tsx
/**
 * The old site's addresses, as redirects (ADR-164).
 *
 * 1. The WordPress import's redirect list (dated post addresses, renamed
 *    practice areas and people), which was written to a file and never loaded:
 *    `--file database-extract/import-runs/production/redirects.json`.
 * 2. Old article addresses that the site's own content still links to,
 *    `/resources/<slug>/` and `/<slug>/`, when a published post has that slug
 *    (directly, through the import list's rename, or as the one post whose
 *    slug the import shortened it to).
 *
 * Existing redirects and real pages are never touched. Dry run by default: it
 * lists the counts and a sample; `--apply` writes them. Idempotent.
 *
 *   npm run db:load-legacy-redirects -- --file <redirects.json> [--apply]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { ownPagePath } from '../src/helpers/link-scan.helper.js';
import {
  normaliseRedirectPath,
  normaliseRedirectTarget,
} from '../src/helpers/redirect-path.helper.js';
import { CustomPage, Insight, LegalPage, Redirect } from '../src/models/index.js';
import { linkedUrls } from '../src/services/link-report.service.js';
import { PAGE_PATHS } from '../src/services/link-target.service.js';

const importList = z.array(
  z.object({ source: z.string(), destination: z.string(), permanent: z.boolean().optional() })
);

interface Planned {
  readonly from: string;
  readonly to: string;
  readonly type: 301 | 302;
}

export interface LegacyRedirectsResult {
  readonly fromImport: number;
  readonly fromContent: number;
  readonly sample: readonly Planned[];
}

const OLD_ARTICLE = /^\/(?:resources\/)?([^/]+)$/;

export async function loadLegacyRedirects(
  entries: z.infer<typeof importList>,
  apply: boolean
): Promise<LegacyRedirectsResult> {
  const [existing, posts, legal, custom] = await Promise.all([
    Redirect.find().select('from').lean<{ from: string }[]>(),
    Insight.find({ status: 'published' }).select('slug').lean<{ slug: string }[]>(),
    LegalPage.find().select('key').lean<{ key: string }[]>(),
    CustomPage.find().select('slug').lean<{ slug: string }[]>(),
  ]);
  const taken = new Set<string>([
    ...existing.map((doc) => doc.from),
    ...Object.values(PAGE_PATHS),
    ...legal.map((doc) => `/${doc.key}`),
    ...custom.map((doc) => `/${doc.slug}`),
  ]);
  const slugs = new Set(posts.map((doc) => doc.slug));

  const fromImport: Planned[] = [];
  /** Old slug → the post it became, from the import list's renames. */
  const renamed = new Map<string, string>();
  for (const entry of entries) {
    const from = normaliseRedirectPath(entry.source);
    const to = normaliseRedirectTarget(entry.destination);
    if (from === null || to === null || from === to) continue;
    const post = /^\/insights\/([^/?#]+)$/.exec(to)?.[1];
    const oldSlug = from.split('/').pop();
    if (post !== undefined && oldSlug !== undefined) renamed.set(oldSlug, post);
    if (taken.has(from)) continue;
    taken.add(from);
    fromImport.push({ from, to, type: entry.permanent === false ? 302 : 301 });
  }

  // The import cut long slugs short, so an old address may start with one.
  const shortened = (slug: string): string | undefined => {
    const matches = [...slugs].filter((post) => post.length >= 40 && slug.startsWith(post));
    return matches.length === 1 ? matches[0] : undefined;
  };

  const fromContent: Planned[] = [];
  for (const url of await linkedUrls()) {
    const raw = ownPagePath(url);
    const from = raw === null ? null : normaliseRedirectPath(raw);
    if (from === null || taken.has(from)) continue;
    const slug = OLD_ARTICLE.exec(from)?.[1];
    if (slug === undefined) continue;
    const post = slugs.has(slug) ? slug : (renamed.get(slug) ?? shortened(slug));
    if (post === undefined || !slugs.has(post)) continue;
    taken.add(from);
    fromContent.push({ from, to: `/insights/${post}`, type: 301 });
  }

  if (apply && fromImport.length + fromContent.length > 0) {
    await Redirect.insertMany(
      [...fromImport, ...fromContent].map((planned) => ({ ...planned, source: 'auto' })),
      { ordered: false }
    );
  }

  return {
    fromImport: fromImport.length,
    fromContent: fromContent.length,
    sample: [...fromImport.slice(0, 3), ...fromContent.slice(0, 3)],
  };
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const apply = process.argv.includes('--apply');
  const at = process.argv.indexOf('--file');
  const file = at === -1 ? undefined : process.argv[at + 1];

  connectDatabase()
    .then(() =>
      loadLegacyRedirects(
        file === undefined ? [] : importList.parse(JSON.parse(readFileSync(file, 'utf8'))),
        apply
      )
    )
    .then(async (result) => {
      logger.info(
        { ...result, dryRun: !apply },
        apply ? 'legacy redirects loaded' : 'dry run: these would be added (add --apply)'
      );
      await disconnectDatabase();
    })
    .catch((error: unknown) => {
      logger.fatal({ err: error }, 'failed to load legacy redirects');
      process.exit(1);
    });
}
