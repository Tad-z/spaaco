import mongoose from 'mongoose';
import type { Model, Types } from 'mongoose';
import { MEDIA_LIBRARY } from '../config/constants.js';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import type { CacheEntity } from '../constants/cache-tags.js';
import { NotFoundError, ValidationError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import {
  findLinks,
  isWordPressLink,
  removeLink,
  replaceLink,
} from '../helpers/link-scan.helper.js';
import {
  isExternalTarget,
  normaliseRedirectPath,
  normaliseRedirectTarget,
} from '../helpers/redirect-path.helper.js';
import { Draft, LinkReport, Media, Redirect } from '../models/index.js';
import { invalidateEntity } from './cache.service.js';
import { createRedirect } from './redirect.service.js';
import { record } from './audit.service.js';
import type { IBrokenLink, ILinkPlace, ILinkReport } from '../interfaces/link-report.interface.js';
import type { BrokenLinkReason } from '../types/api.js';

/**
 * The broken-links report and its fix (ADR-097).
 *
 * Nightly, every live record is searched for links (`link-scan.helper.ts`).
 * A link into the old WordPress `/wp-content/` folder is broken unless a
 * redirect catches it; an outside link is broken when it answers 404 or 410,
 * or not at all within the timeout. The result is one stored document.
 *
 * A fix rewrites the address in every record and draft holding it, clears
 * those pages' caches, and can add a redirect from the old site path.
 */

interface Scanned {
  readonly model: string;
  /** The name places are reported under, as in `usedBy`. */
  readonly collection: string;
  readonly entity: CacheEntity;
  /** The field cache tags are keyed by. */
  readonly tagField: string;
}

const camel = (value: string): string =>
  value.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());

/** Every model holding site content, and how to clear its caches. */
const SCANNED: readonly Scanned[] = [
  ...Object.entries(CONTENT_COLLECTIONS).map(([collection, config]) => ({
    model: config.model,
    collection: camel(collection),
    entity: config.cacheEntity,
    tagField: 'slug',
  })),
  { model: 'Page', collection: 'pages', entity: 'page', tagField: 'key' },
  { model: 'LegalPage', collection: 'legalPages', entity: 'legalPage', tagField: 'key' },
  { model: 'Settings', collection: 'settings', entity: 'settings', tagField: 'key' },
];

type LeanDoc = Record<string, unknown> & { _id: Types.ObjectId };

const modelOf = (name: string): Model<unknown> => mongoose.model(name) as unknown as Model<unknown>;

/** What a person would call the record. */
function labelOf(doc: LeanDoc): string {
  for (const key of ['title', 'name', 'question', 'key']) {
    const value = doc[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  const person = [doc.firstName, doc.lastName].filter((part) => typeof part === 'string');
  return person.join(' ');
}

/** Every link on the site, with the places it appears. */
async function collectLinks(): Promise<Map<string, ILinkPlace[]>> {
  const links = new Map<string, ILinkPlace[]>();

  for (const scanned of SCANNED) {
    const docs = await modelOf(scanned.model).find({}).lean<LeanDoc[]>();

    for (const doc of docs) {
      const seen = new Set<string>();
      for (const { url, field } of findLinks(doc)) {
        if (seen.has(`${url} ${field}`)) continue;
        seen.add(`${url} ${field}`);

        const places = links.get(url) ?? [];
        places.push({
          collection: scanned.collection,
          id: doc._id.toHexString(),
          label: labelOf(doc),
          field,
        });
        links.set(url, places);
      }
    }
  }

  return links;
}

/**
 * Every address any live record links to. A library file linked by its URL
 * in rich text (as a fixed broken link is) is in use, though no id points at
 * it, so the report's unused list leaves it out.
 */
export async function linkedUrls(): Promise<Set<string>> {
  return new Set((await collectLinks()).keys());
}

/** `fetch`, replaceable in tests, which must never reach the network. */
type Fetch = (url: string, init: RequestInit) => Promise<{ status: number }>;

let fetchImpl: Fetch = (url, init) => fetch(url, init);

export function setLinkChecker(next: Fetch | undefined): void {
  fetchImpl = next ?? ((url, init) => fetch(url, init));
}

/**
 * Why an outside link is broken, or null when it is fine.
 *
 * Only 404 and 410 count as "not found": a 403 or a 999 is usually a site
 * refusing robots, and calling it broken would bury the real ones. Some
 * servers refuse HEAD, so a 405 or 501 is retried as a GET.
 */
async function checkExternal(url: string): Promise<BrokenLinkReason | null> {
  const target = url.replace(/&amp;/g, '&');
  const ask = async (method: 'HEAD' | 'GET'): Promise<number> =>
    (
      await fetchImpl(target, {
        method,
        redirect: 'follow',
        signal: AbortSignal.timeout(MEDIA_LIBRARY.linkCheck.timeoutMs),
      })
    ).status;

  try {
    let status = await ask('HEAD');
    if (status === 405 || status === 501) status = await ask('GET');
    return status === 404 || status === 410 ? 'not_found' : null;
  } catch {
    return 'unreachable';
  }
}

/** Run `task` over `items`, at most `limit` at a time. */
async function inPool<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await task(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Check every link on the site and store the result. The nightly job's body. */
export async function runLinkReport(): Promise<ILinkReport> {
  const links = await collectLinks();
  const broken: IBrokenLink[] = [];

  const wordpress = [...links.keys()].filter(isWordPressLink);
  for (const url of wordpress) {
    const path = normaliseRedirectPath(url);
    if (path !== null && (await Redirect.exists({ from: path }))) continue;
    broken.push({ url, reason: 'old_wordpress', places: links.get(url) ?? [] });
  }

  const external = [...links.keys()].filter((url) => !isWordPressLink(url));
  const checked = external.slice(0, MEDIA_LIBRARY.linkCheck.maxUrls);
  const verdicts = await inPool(checked, MEDIA_LIBRARY.linkCheck.concurrency, checkExternal);
  checked.forEach((url, index) => {
    const reason = verdicts[index];
    if (reason) broken.push({ url, reason, places: links.get(url) ?? [] });
  });

  const report: ILinkReport = {
    key: 'media',
    checkedAt: new Date(),
    skipped: external.length - checked.length,
    brokenLinks: broken,
  };
  await LinkReport.replaceOne({ key: 'media' }, report, { upsert: true });
  return report;
}

/** When the report last ran, so a restart does not re-run a fresh one. */
export async function lastReportAt(): Promise<Date | null> {
  const last = await LinkReport.findOne({ key: 'media' })
    .select('checkedAt')
    .lean<{ checkedAt: Date } | null>();
  return last?.checkedAt ?? null;
}

export async function getLinkReport(): Promise<ILinkReport | null> {
  return LinkReport.findOne({ key: 'media' }).lean<ILinkReport | null>();
}

export interface FixLinkInput {
  readonly url: string;
  readonly mediaId?: string;
  readonly to?: string;
  readonly remove?: true;
  readonly redirect: boolean;
}

export interface FixLinkResult {
  readonly url: string;
  /** Null when the link was removed rather than replaced. */
  readonly replacedWith: string | null;
  readonly places: number;
  readonly redirectFrom: string | null;
}

/** The address the link should now hold. */
async function replacementFor(input: FixLinkInput): Promise<string> {
  if (input.mediaId !== undefined) {
    const media = await Media.findById(input.mediaId).select('url').lean<{ url: string } | null>();
    if (!media) throw new NotFoundError('Media file');
    return media.url;
  }

  const to = normaliseRedirectTarget(input.to ?? '');
  if (to === null) {
    throw new ValidationError('The new address is not valid', [
      { path: 'to', message: 'must be a path starting with / or an http(s) URL' },
    ]);
  }
  return to;
}

/** The old site path to redirect, or a 400 for an outside URL, which cannot be. */
function redirectSource(url: string): string {
  const onSite = url.startsWith('/') || (isWordPressLink(url) && isExternalTarget(url));
  const path = onSite ? normaliseRedirectPath(url) : null;
  if (path === null) {
    throw new ValidationError('Only an old address on this site can be redirected', [
      { path: 'redirect', message: 'this link points to another site' },
    ]);
  }
  return path;
}

interface PendingWrite {
  readonly model: Model<unknown>;
  readonly id: Types.ObjectId;
  readonly set: Record<string, unknown>;
  readonly revisioned: boolean;
  readonly cache?: { entity: CacheEntity; key: string };
}

/** Every write the fix needs, worked out before anything is changed. */
async function plannedWrites(from: string, to: string | null): Promise<PendingWrite[]> {
  const edit = (value: Record<string, unknown>): { changed: Record<string, unknown> } =>
    to === null ? removeLink(value, from) : replaceLink(value, from, to);

  const writes: PendingWrite[] = [];

  for (const scanned of SCANNED) {
    const model = modelOf(scanned.model);
    // `path()` is typed as always returning, but is undefined for a missing path.
    const revisioned = (model.schema.path('revision') as unknown) !== undefined;
    for (const doc of await model.find({}).lean<LeanDoc[]>()) {
      const { changed } = edit(doc);
      if (Object.keys(changed).length === 0) continue;
      const key = doc[scanned.tagField];
      writes.push({
        model,
        id: doc._id,
        set: changed,
        revisioned,
        cache: { entity: scanned.entity, key: typeof key === 'string' ? key : '' },
      });
    }
  }

  // Drafts too, or publishing one would bring the dead link back.
  const drafts = await Draft.find({}).select('data').lean<LeanDoc[]>();
  for (const draft of drafts) {
    const data = (draft.data ?? {}) as Record<string, unknown>;
    const { changed } = edit(data);
    if (Object.keys(changed).length === 0) continue;
    writes.push({
      model: Draft as unknown as Model<unknown>,
      id: draft._id,
      set: Object.fromEntries(
        Object.entries(changed).map(([key, value]) => [`data.${key}`, value])
      ),
      revisioned: false,
    });
  }

  return writes;
}

export async function fixBrokenLink(
  input: FixLinkInput,
  context: { actorId?: Types.ObjectId } = {}
): Promise<FixLinkResult> {
  const replacedWith = input.remove === true ? null : await replacementFor(input);
  const from = input.redirect && replacedWith !== null ? redirectSource(input.url) : null;

  const writes = await plannedWrites(input.url, replacedWith);
  if (writes.length === 0) throw new NotFoundError('Link');

  // The redirect first: it is the step that can still be refused (409, a
  // loop), and refusing it should leave the content as it was.
  if (from !== null && replacedWith !== null) {
    await createRedirect({ from, to: replacedWith }, context);
  }

  for (const write of writes) {
    await write.model.updateOne(
      { _id: write.id },
      { $set: write.set, ...(write.revisioned ? { $inc: { revision: 1 } } : {}) },
      { runValidators: false }
    );
    if (write.cache) invalidateEntity(write.cache.entity, write.cache.key);
  }

  await LinkReport.updateOne({ key: 'media' }, { $pull: { brokenLinks: { url: input.url } } });
  await record({
    action: 'media.fix_link',
    entity: 'media',
    entityId: null,
    actor: context.actorId ?? null,
    meta: { url: input.url, replacedWith, places: writes.length, redirect: from },
  });
  logger.info({ url: input.url, places: writes.length }, 'fixed a broken link');

  return { url: input.url, replacedWith, places: writes.length, redirectFrom: from };
}
