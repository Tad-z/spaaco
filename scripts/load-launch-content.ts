#!/usr/bin/env tsx
/**
 * Loads the firm's website copy into an empty database, once, at launch.
 *
 * The copy in `fixtures/seed/` was transcribed from the designs. Without this,
 * somebody at the firm retypes forty pages of text that already exists, and
 * introduces a different set of typos than the designs have.
 *
 * Three rules make it safe to hand to somebody who has not read the code.
 *
 * It **refuses a database that already has content**, so it cannot overwrite a
 * week of the firm's edits — there is no `--force`, because the recovery from
 * getting that wrong is a database restore.
 *
 * It creates **every collection item as a draft**. The firm reviews each one,
 * uploads the real photographs, and publishes deliberately.
 *
 * Pages and settings are the exception, and it is worth being plain about it:
 * they are singletons with no publish state — the site has no shell without
 * them — so their content *is* live the moment this runs, including the
 * `[PENDING FROM FIRM]` markers the transcription left behind. Run this before
 * the domain points at the site, and review the page copy first.
 *
 * It creates **no images**. `scripts/seed.ts` invents placehold.co pictures,
 * which is right for development and wrong here: a placeholder that reaches
 * production is a placeholder somebody has to notice. Image fields are left
 * empty, and the dashboard shows them as the gaps they are.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Types } from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/core/db.js';
import { logger } from '../src/core/logger.js';
import { legalPageWriteSchema } from '../src/validators/legal-page.validator.js';
import {
  Award,
  Faq,
  Industry,
  Insight,
  Job,
  LegalPage,
  Office,
  Page,
  Person,
  PracticeArea,
  RecognitionDirectory,
  Settings,
} from '../src/models/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEED_DIR = join(ROOT, 'fixtures', 'seed');

type Json = Record<string, unknown>;
type SlugMap = Map<string, Types.ObjectId>;

const readJson = (file: string): unknown => JSON.parse(readFileSync(join(SEED_DIR, file), 'utf8'));

const readDocs = (file: string): Json[] => {
  const parsed = readJson(file);
  if (!Array.isArray(parsed)) throw new Error(`${file} should contain an array`);

  return parsed as Json[];
};

const readDoc = (file: string): Json => {
  const parsed = readJson(file);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${file} should contain an object`);
  }

  return parsed as Json;
};

/**
 * Strip every placeholder image descriptor, leaving the field null.
 *
 * The fixtures describe images as `{ placeholder, width, height, alt }`. The
 * dev seed turns those into real Media records pointing at placehold.co; here
 * they become nothing at all, so the firm sees an empty image slot rather than
 * a grey rectangle that looks deliberate.
 */
const isMediaPlaceholder = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  ('placeholder' in value || 'placeholderDocument' in value);

function withoutImages(value: unknown): unknown {
  // A carousel of placeholders becomes an empty carousel, not a list of nulls.
  if (Array.isArray(value))
    return value.filter((item) => !isMediaPlaceholder(item)).map(withoutImages);
  if (typeof value !== 'object' || value === null) return value;

  if (isMediaPlaceholder(value)) return null;

  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [key, withoutImages(nested)])
  );
}

const asJson = (value: unknown): Json => withoutImages(value) as Json;

/**
 * Every collection this loader writes, and the two operations it needs from
 * each: counting, for the emptiness guard, and clearing, for the rollback.
 *
 * A structural type rather than `Model<never>`: the models have different
 * document types, so a shared Mongoose generic would need a cast per entry,
 * and what is actually required here is two methods.
 */
interface Countable {
  countDocuments(): Promise<number>;
  deleteMany(filter: Record<string, never>): Promise<unknown>;
}

const COLLECTIONS: readonly { name: string; model: Countable }[] = [
  { name: 'practice areas', model: PracticeArea },
  { name: 'people', model: Person },
  { name: 'offices', model: Office },
  { name: 'insights', model: Insight },
  { name: 'industries', model: Industry },
  { name: 'recognition directories', model: RecognitionDirectory },
  { name: 'awards', model: Award },
  { name: 'legal pages', model: LegalPage },
  { name: 'FAQs', model: Faq },
  { name: 'jobs', model: Job },
  { name: 'pages', model: Page },
  { name: 'settings', model: Settings },
];

/** What is already there, so the refusal can say what it found. */
export async function existingContent(): Promise<string[]> {
  const counts = await Promise.all(
    COLLECTIONS.map(async ({ name, model }) => ({ name, count: await model.countDocuments() }))
  );

  return counts
    .filter(({ count }) => count > 0)
    .map(({ name, count }) => `${String(count)} ${name}`);
}

export interface LoadResult {
  readonly practiceAreas: number;
  readonly people: number;
  readonly offices: number;
  readonly insights: number;
  readonly industries: number;
  readonly recognitionDirectories: number;
  readonly awards: number;
  readonly legalPages: number;
  readonly faqs: number;
  readonly jobs: number;
  readonly pages: number;
  readonly settings: number;
}

const toId = (map: SlugMap, slug: unknown): Types.ObjectId | null =>
  typeof slug === 'string' ? (map.get(slug) ?? null) : null;

const toIds = (map: SlugMap, slugs: unknown): Types.ObjectId[] =>
  Array.isArray(slugs)
    ? slugs.map((slug) => toId(map, slug)).filter((id): id is Types.ObjectId => id !== null)
    : [];

/**
 * Load the copy. The caller has already checked the database is empty.
 *
 * Exported so the refusal and the draft rule can be tested without a CLI.
 */
export async function loadLaunchContent(): Promise<LoadResult> {
  const draft = { status: 'draft' as const, publishedAt: null };

  try {
    return await write(draft);
  } catch (error: unknown) {
    // A half-loaded database is the worst outcome: the guard refuses to run
    // again, there is no --force, and the operator's only recovery would be
    // dropping collections by hand in production. So a failure undoes itself.
    await rollback();
    throw error;
  }
}

/** Remove everything the loader creates, for a run that failed partway. */
async function rollback(): Promise<void> {
  for (const { model } of COLLECTIONS) await model.deleteMany({});
}

async function write(draft: { status: 'draft'; publishedAt: null }): Promise<LoadResult> {
  // Offices and practice areas first: people, jobs and insights point at them.
  const officeIds: SlugMap = new Map();
  for (const doc of readDocs('offices.json')) {
    const { slug, ...rest } = asJson(doc);
    const created = await Office.create({ ...rest, slug, ...draft });
    officeIds.set(String(slug), created._id);
  }

  const industryIds: SlugMap = new Map();
  for (const doc of readDocs('industries.json')) {
    const { slug, ...rest } = asJson(doc);
    const created = await Industry.create({ ...rest, slug, ...draft });
    industryIds.set(String(slug), created._id);
  }

  // A practice area names its lead, who does not exist yet; it is set once
  // the people are in.
  const practiceAreaIds: SlugMap = new Map();
  const leads = new Map<string, unknown>();
  for (const doc of readDocs('practice-areas.json')) {
    const { slug, lead, industries, ...rest } = asJson(doc);
    leads.set(String(slug), lead);
    const created = await PracticeArea.create({
      ...rest,
      slug,
      industries: toIds(industryIds, industries),
      ...draft,
    });
    practiceAreaIds.set(String(slug), created._id);
  }

  const peopleIds: SlugMap = new Map();
  for (const doc of readDocs('people.json')) {
    const { slug, practiceAreas, primaryPracticeArea, office, ...rest } = asJson(doc);
    const created = await Person.create({
      ...rest,
      slug,
      primaryPracticeArea: toId(practiceAreaIds, primaryPracticeArea),
      practiceAreas: toIds(practiceAreaIds, practiceAreas),
      office: toId(officeIds, office),
      ...draft,
    });
    peopleIds.set(String(slug), created._id);
  }

  for (const [slug, lead] of leads) {
    await PracticeArea.updateOne({ slug }, { $set: { lead: toId(peopleIds, lead) } });
  }

  // Never `insights.demo.json`: demo repeats must not reach production.
  for (const doc of readDocs('insights.json')) {
    const { slug, practiceAreas, author, ...rest } = asJson(doc);
    await Insight.create({
      ...rest,
      slug,
      practiceAreas: toIds(practiceAreaIds, practiceAreas),
      // Null is meaningful: it means the firm wrote it.
      author: toId(peopleIds, author),
      ...draft,
    });
  }

  const directoryIds: SlugMap = new Map();
  for (const doc of readDocs('recognition-directories.json')) {
    const { slug, ...rest } = asJson(doc);
    const created = await RecognitionDirectory.create({ ...rest, slug, ...draft });
    directoryIds.set(String(slug), created._id);
  }

  for (const doc of readDocs('awards.json')) {
    const { slug, directory, ...rest } = asJson(doc);
    await Award.create({ ...rest, slug, directory: toId(directoryIds, directory), ...draft });
  }

  // Legal pages have a status, unlike pages: a legal text nobody at the firm
  // has approved must not go live because a script ran.
  for (const doc of readDocs('legal-pages.json')) {
    const { key, ...rest } = asJson(doc);
    await LegalPage.create({ key, ...legalPageWriteSchema.parse({ ...rest, status: 'draft' }) });
  }

  for (const doc of readDocs('faqs.json')) {
    const { slug, ...rest } = asJson(doc);
    await Faq.create({ ...rest, slug, ...draft });
  }

  for (const doc of readDocs('jobs.json')) {
    const { slug, practiceArea, office, ...rest } = asJson(doc);
    await Job.create({
      ...rest,
      slug,
      practiceArea: toId(practiceAreaIds, practiceArea),
      office: toId(officeIds, office),
      // A vacancy the firm has not reviewed must not be open to applications.
      isOpen: false,
      ...draft,
    });
  }

  // Pages and settings have no publish state, so unlike everything above,
  // their content is public as soon as it exists. The CLI says so.
  for (const doc of readDocs('pages.json')) {
    const { key, story, ...rest } = asJson(doc);
    const sections: Json = { ...rest };

    if (story !== undefined && story !== null) {
      const { quotePerson, ...storyRest } = story as Json;
      sections.story = { ...storyRest, quotePerson: toId(peopleIds, quotePerson) };
    }

    await Page.create({ key, ...sections });
  }

  const { key: settingsKey, ...settingsRest } = asJson(readDoc('settings.json'));
  await Settings.create({ ...settingsRest, key: settingsKey ?? 'site' });

  return {
    practiceAreas: await PracticeArea.countDocuments(),
    people: await Person.countDocuments(),
    offices: await Office.countDocuments(),
    insights: await Insight.countDocuments(),
    industries: await Industry.countDocuments(),
    recognitionDirectories: await RecognitionDirectory.countDocuments(),
    awards: await Award.countDocuments(),
    legalPages: await LegalPage.countDocuments(),
    faqs: await Faq.countDocuments(),
    jobs: await Job.countDocuments(),
    pages: await Page.countDocuments(),
    settings: await Settings.countDocuments(),
  };
}

async function main(): Promise<void> {
  if (!process.argv.includes('--confirm')) {
    logger.error(
      "This writes the firm's launch copy into the database this environment points at. " +
        'Re-run with --confirm once you are sure that is the right database.'
    );
    process.exitCode = 1;
    return;
  }

  await connectDatabase();

  try {
    const existing = await existingContent();

    if (existing.length > 0) {
      // No --force. Getting this wrong means restoring a backup, and a flag
      // that exists is a flag somebody will reach for at 2am.
      logger.error(
        { found: existing },
        'This database already has content, so nothing was written. ' +
          'The loader only ever runs once, into an empty database.'
      );
      process.exitCode = 1;
      return;
    }

    const result = await loadLaunchContent();

    logger.info(result, 'launch content loaded, with no images');
    logger.warn(
      'Pages and settings have no draft state, so the page copy — including ' +
        'any [PENDING FROM FIRM] markers — is live NOW. Review it before the ' +
        'domain points at the site.'
    );
    logger.info(
      'Next: sign in to the dashboard, review each item, upload the real ' +
        'photographs, and publish what is ready.'
    );
  } finally {
    await disconnectDatabase();
  }
}

/** Only run when invoked directly, so the tests can import the functions. */
if (
  process.argv[1] !== undefined &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'))
) {
  await main();
}
