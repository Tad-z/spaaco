import mongoose from 'mongoose';
import type { Model, Types } from 'mongoose';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import type { AdminCollection, ContentCollectionConfig } from '../constants/content-collections.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { invalidateEntity } from './cache.service.js';
import { record } from './audit.service.js';
import { assertMediaKinds } from './media.service.js';
import { deleteDraft, findDraft } from './draft.service.js';
import { Draft } from '../models/index.js';
import { contentLabel, moveToTrash } from './trash.service.js';
import { clearAutoRedirectFrom, redirectOnRename } from './redirect.service.js';
import { assertCategoriesExist } from './insight-category.service.js';
import { assertTopicsExist } from './topic.service.js';
import { publicPathFor } from '../helpers/redirect-path.helper.js';
import { applyPracticeAreaTemplate } from '../helpers/practice-area-template.helper.js';
import { applyCustomPageTemplate } from '../helpers/custom-page-template.helper.js';
import { readBeforeSync, syncAfterWrite } from './key-contacts.service.js';
import type { KeyContactsBefore } from './key-contacts.service.js';
import type { ErrorDetail } from '../types/api.js';

/**
 * One implementation of CRUD for all the content collections.
 *
 * Everything that differs between them lives in
 * `constants/content-collections.ts`, so behaviour that must be identical —
 * optimistic locking, reference checks before delete, cache invalidation,
 * audit entries — is written once and cannot drift between collections.
 */

export interface ActorContext {
  readonly actorId?: Types.ObjectId;
  /** Role keys. The ADR-059/073 field rules are `super_admin` only (ADR-079). */
  readonly role?: string;
}

export interface ListOptions {
  readonly status?: 'draft' | 'published';
  readonly q?: string;
  /** Insights only: one category, or one stage of review. */
  readonly category?: string;
  readonly review?: 'in_review' | 'changes_requested' | 'approved';
  /** Stories only (ADR-121): the list's cause and year filters, and partner for its story count. */
  readonly cause?: string;
  readonly partner?: string;
  readonly year?: number;
  /** Insights only: posts with a publish scheduled, or tagged with an area (ADR-133). */
  readonly scheduled?: 'true';
  readonly practiceArea?: string;
  /** Insights only: one topic's posts, or posts with no practice area and no topic (ADR-155). */
  readonly topic?: string;
  readonly untagged?: 'true';
  readonly page: number;
  readonly pageSize: number;
}

/**
 * A stored document. The shape varies by collection, so only the fields this
 * layer actually needs are typed; `slug` among them, since every cache tag and
 * audit entry quotes it.
 */
export type ContentDoc = Record<string, unknown> & {
  _id: Types.ObjectId;
  revision: number;
  slug: string;
};

const config = (collection: AdminCollection): ContentCollectionConfig =>
  CONTENT_COLLECTIONS[collection];

const modelFor = (collection: AdminCollection): Model<unknown> =>
  mongoose.model(config(collection).model) as unknown as Model<unknown>;

/** Escape a user-supplied string before it becomes part of a regex. */
const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listContent(
  collection: AdminCollection,
  options: ListOptions
): Promise<{ items: ContentDoc[]; total: number }> {
  const filter: Record<string, unknown> = {};

  // Admin lists show every status by default: an editor looking for a draft
  // should not have to know to ask for it.
  if (options.status !== undefined) filter.status = options.status;

  if (collection === 'insights') {
    if (options.category !== undefined) filter.categories = options.category;
    if (options.review !== undefined) filter['review.state'] = options.review;
    if (options.practiceArea !== undefined) filter.practiceAreas = options.practiceArea;
    if (options.topic !== undefined) filter.topics = options.topic;
    if (options.untagged !== undefined) {
      filter['practiceAreas.0'] = { $exists: false };
      filter['topics.0'] = { $exists: false };
    }
    if (options.scheduled !== undefined) {
      const scheduled = await Draft.find({ entity: 'insights', scheduledFor: { $type: 'date' } })
        .select('key')
        .lean<{ key: string }[]>();
      filter._id = { $in: scheduled.map((draft) => draft.key) };
    }
  }

  if (collection === 'stories') {
    if (options.cause !== undefined) filter.causes = options.cause;
    if (options.partner !== undefined) filter.partners = options.partner;
    if (options.year !== undefined) {
      filter.startDate = {
        $gte: new Date(Date.UTC(options.year, 0, 1)),
        $lt: new Date(Date.UTC(options.year + 1, 0, 1)),
      };
    }
  }

  if (options.q !== undefined && options.q !== '') {
    const pattern = new RegExp(escapeRegex(options.q), 'i');
    filter.$or = config(collection).searchFields.map((field) => ({ [field]: pattern }));
  }

  const model = modelFor(collection);

  const [items, total] = await Promise.all([
    model
      .find(filter)
      .sort({ order: 1, createdAt: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<ContentDoc[]>(),
    model.countDocuments(filter),
  ]);

  return { items, total };
}

export async function getContent(collection: AdminCollection, id: string): Promise<ContentDoc> {
  const doc = await modelFor(collection).findById(id).lean<ContentDoc | null>();
  if (!doc) throw new NotFoundError(config(collection).label);
  return doc;
}

interface LegacyImportInput {
  readonly source: string;
  readonly legacyId: number;
  readonly publishedAt?: string;
}

/** An insight's date moved by a write, for the audit log (ADR-073). */
interface DateChange {
  readonly from: string | null;
  readonly to: string;
}

const sameInstant = (a: Date | null, b: Date | null): boolean =>
  a === null || b === null ? a === b : a.getTime() === b.getTime();

/**
 * Applies a write's `publishedAt`: the date an insight shows (ADR-073).
 *
 * Any role may send back the date a GET returned, so the dashboard can round-
 * trip the record; the field is then dropped as a no-op. Changing it is for an
 * administrator, because it moves the article in every date-ordered listing
 * and was otherwise set only by the audited publish action. A date cannot be
 * cleared, since a published insight must keep one.
 */
export async function applyPublishedAt(
  model: Model<unknown>,
  id: string | undefined,
  input: Record<string, unknown>,
  context: ActorContext
): Promise<{ input: Record<string, unknown>; change?: DateChange }> {
  if (input.publishedAt === undefined) return { input };

  const { publishedAt, ...rest } = input;
  // Validated as an ISO date-time or null by the request schema.
  const next = typeof publishedAt === 'string' ? new Date(publishedAt) : null;

  const stored =
    id === undefined
      ? null
      : ((
          await model
            .findById(id)
            .select('publishedAt')
            .lean<{ publishedAt?: Date | null } | null>()
        )?.publishedAt ?? null);

  if (sameInstant(next, stored)) return { input: rest };

  if (next === null) {
    throw new ValidationError('An insight keeps its date once it has one', [
      { path: 'publishedAt', message: 'a date cannot be cleared' },
    ]);
  }

  if (context.role !== 'super_admin') {
    throw new ForbiddenError("Only an administrator can change an insight's date", [
      { path: 'publishedAt', message: 'requires the super_admin role' },
    ]);
  }

  return {
    input: { ...rest, publishedAt: next },
    change: { from: stored?.toISOString() ?? null, to: next.toISOString() },
  };
}

/** Writes the audit entry for a moved date (ADR-073). */
async function recordDateChange(
  collection: AdminCollection,
  doc: ContentDoc,
  change: DateChange | undefined,
  context: ActorContext
): Promise<void> {
  if (change === undefined) return;
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.backdate`,
    entity: config(collection).model,
    entityId: doc._id,
    meta: { slug: doc.slug, from: change.from, to: change.to },
  });
}

/**
 * Turns a write's `legacyImport` into the stored `legacy` block (ADR-059).
 *
 * Admins only. An import may set an insight's `publishedAt`, as an admin's
 * plain `publishedAt` can (ADR-073), so it is refused outright from any other
 * role rather than ignored: an editor sending it has a client bug worth
 * hearing about. Returns the input unchanged when there is no `legacyImport`.
 */
function applyLegacyImport(
  input: Record<string, unknown>,
  context: ActorContext
): { input: Record<string, unknown>; legacy?: LegacyImportInput } {
  if (input.legacyImport === undefined) return { input };

  if (context.role !== 'super_admin') {
    throw new ForbiddenError('Only an administrator can import content', [
      { path: 'legacyImport', message: 'requires the super_admin role' },
    ]);
  }

  // Validated by the request schema before it reaches here.
  const { legacyImport, ...rest } = input;
  const legacy = legacyImport as LegacyImportInput;

  const output: Record<string, unknown> = {
    ...rest,
    legacy: { source: legacy.source, legacyId: legacy.legacyId, importedAt: new Date() },
  };
  if (legacy.publishedAt !== undefined) output.publishedAt = new Date(legacy.publishedAt);

  return { input: output, legacy };
}

export async function createContent(
  collection: AdminCollection,
  input: Record<string, unknown>,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const model = modelFor(collection);
  const templated =
    collection === 'practice-areas'
      ? applyPracticeAreaTemplate(input)
      : collection === 'custom-pages'
        ? applyCustomPageTemplate(input)
        : input;
  await assertMediaKinds(config(collection).model, templated);
  if (collection === 'insights') {
    await assertCategoriesExist(input.categories);
    await assertTopicsExist(input.topics);
  }
  const dated = await applyPublishedAt(model, undefined, templated, context);
  const { input: data, legacy } = applyLegacyImport(dated.input, context);

  const created = await model.create({ ...data, createdBy: context.actorId ?? null });
  const doc = (created as unknown as { toObject: () => ContentDoc }).toObject();
  await syncAfterWrite(collection, doc, null);

  invalidateEntity(config(collection).cacheEntity, doc.slug);
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.create`,
    entity: config(collection).model,
    entityId: doc._id,
    meta: legacy === undefined ? { slug: doc.slug } : { slug: doc.slug, legacyImport: legacy },
  });
  await recordDateChange(collection, doc, dated.change, context);

  return doc;
}

/**
 * Update with optimistic locking.
 *
 * The revision is checked inside the same `findOneAndUpdate` that applies the
 * change, so two editors saving concurrently cannot both succeed: the second
 * matches nothing and gets a 409 carrying the current revision (ADR-015).
 */
/**
 * Apply an update to the stored document itself. Through the dashboard this is
 * reached only for an item not yet live, or when a draft is published; a live
 * item's edits are staged first (`content-draft.service.ts`, ADR-075).
 */
export async function writeContentLive(
  collection: AdminCollection,
  id: string,
  expectedRevision: number,
  input: Record<string, unknown>,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const model = modelFor(collection);
  await assertMediaKinds(config(collection).model, input);
  if (collection === 'insights') {
    await assertInsightExclusives(model, id, input);
    await assertCategoriesExist(input.categories);
    await assertTopicsExist(input.topics);
  }
  const dated = await applyPublishedAt(model, id, input, context);
  const { input: data, legacy } = applyLegacyImport(dated.input, context);
  const before = await addressBefore(model, collection, id, data);
  const linksBefore: KeyContactsBefore = await readBeforeSync(collection, id, data);

  const updated = await model
    .findOneAndUpdate(
      { _id: id, revision: expectedRevision },
      { $set: { ...data, updatedBy: context.actorId ?? null }, $inc: { revision: 1 } },
      { new: true, runValidators: true }
    )
    .lean<ContentDoc | null>();

  if (updated) {
    invalidateEntity(config(collection).cacheEntity, updated.slug);
    await keepOldAddress(collection, before, updated.slug, context);
    await syncAfterWrite(collection, updated, linksBefore);
    // Ordinary edits are not audited, but an import can move `publishedAt`,
    // which is otherwise only ever set by the audited publish action.
    if (legacy !== undefined) {
      await record({
        actor: context.actorId ?? null,
        action: `${collection}.import`,
        entity: config(collection).model,
        entityId: updated._id,
        meta: { slug: updated.slug, legacyImport: legacy },
      });
    }
    await recordDateChange(collection, updated, dated.change, context);
    return updated;
  }

  // Nothing matched: either the record is gone, or somebody else saved first.
  const current = await model.findById(id).lean<ContentDoc | null>();
  if (!current) throw new NotFoundError(config(collection).label);

  throw new ConflictError(
    'This record changed since you loaded it. Reload and reapply your changes.',
    [{ path: 'revision', message: `current revision is ${String(current.revision)}` }]
  );
}

/**
 * The slug a live, renameable item had before a write that changes it; null
 * when the write cannot move a public address (ADR-083).
 */
async function addressBefore(
  model: Model<unknown>,
  collection: AdminCollection,
  id: string,
  data: Record<string, unknown>
): Promise<string | null> {
  if (typeof data.slug !== 'string' || publicPathFor(collection, data.slug) === null) return null;

  const current = await model
    .findById(id)
    .select('slug status')
    .lean<{ slug: string; status: string } | null>();
  return current?.status === 'published' ? current.slug : null;
}

/** Old links to a renamed live item keep working: a 301 to its new address. */
async function keepOldAddress(
  collection: AdminCollection,
  oldSlug: string | null,
  newSlug: string,
  context: ActorContext
): Promise<void> {
  if (oldSlug === null || oldSlug === newSlug) return;

  const from = publicPathFor(collection, oldSlug);
  const to = publicPathFor(collection, newSlug);
  if (from !== null && to !== null) await redirectOnRename(from, to, context);
}

/** Insight fields of which at most one may be set, with the error each pair gives. */
const INSIGHT_EXCLUSIVES = [
  {
    // "Read Article" goes to one place (ADR-051).
    fields: ['externalUrl', 'document'],
    message: 'An article links to an external URL or a document, not both',
    detail: { path: 'document', message: 'set either externalUrl or document, not both' },
  },
  {
    // An attorney's profile or a named writer, not both (ADR-060).
    fields: ['author', 'authorName'],
    message: 'An article credits an attorney or names a writer, not both',
    detail: { path: 'authorName', message: 'set either author or authorName, not both' },
  },
  {
    // The writer's photo, which an attorney never has: theirs is on the profile (ADR-064).
    fields: ['author', 'authorPhoto'],
    message: "authorPhoto is a named writer's photo, not an attorney's",
    detail: {
      path: 'authorPhoto',
      message: "authorPhoto is the named writer's photo; an attorney uses their profile photo",
    },
  },
] as const;

/**
 * The request schema catches both halves of a pair in one body; this catches a
 * patch that sets one while the stored record already has the other.
 */
export async function assertInsightExclusives(
  model: Model<unknown>,
  id: string,
  input: Record<string, unknown>
): Promise<void> {
  const touched = INSIGHT_EXCLUSIVES.filter(({ fields }) => fields.some((field) => input[field]));
  if (touched.length === 0) return;

  const current = await model
    .findById(id)
    .select([...touched.flatMap(({ fields }) => fields), 'type'].join(' '))
    .lean<Record<string, unknown> | null>();
  if (!current) return;

  const merged = { ...current, ...input };
  for (const { fields, message, detail } of touched) {
    // An external publication links to the original and offers the PDF (ADR-091).
    if (fields[0] === 'externalUrl' && merged.type === 'external_publication') continue;
    if (fields.every((field) => merged[field])) throw new ValidationError(message, [detail]);
  }
}

export async function setPublished(
  collection: AdminCollection,
  id: string,
  published: boolean,
  context: ActorContext = {},
  /** False when the caller records the publish itself, with its version (ADR-149). */
  audit = true
): Promise<ContentDoc> {
  const model = modelFor(collection);
  const existing = await model.findById(id).lean<ContentDoc | null>();
  if (!existing) throw new NotFoundError(config(collection).label);

  const update: Record<string, unknown> = {
    status: published ? 'published' : 'draft',
    updatedBy: context.actorId ?? null,
  };

  // Stamped once, on first publish, so republishing keeps the original date.
  if (published && (existing.publishedAt === null || existing.publishedAt === undefined)) {
    update.publishedAt = new Date();
  }

  // A leaver brought back is no longer one, and their address works again (ADR-087).
  const returning = published && collection === 'people' && Boolean(existing.leftAt);
  if (returning) update.leftAt = null;

  const updated = await model
    .findOneAndUpdate({ _id: id }, { $set: update, $inc: { revision: 1 } }, { new: true })
    .lean<ContentDoc | null>();

  if (!updated) throw new NotFoundError(config(collection).label);

  // Live at its address again (a leaver back, ADR-087; an archived area
  // restored, ADR-086): an automatic redirect away from it goes.
  const path = publicPathFor(collection, updated.slug);
  if (published && path !== null) await clearAutoRedirectFrom(path, context);

  invalidateEntity(config(collection).cacheEntity, updated.slug);
  if (!audit) return updated;
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.${published ? 'publish' : 'unpublish'}`,
    entity: config(collection).model,
    entityId: updated._id,
    meta: { slug: updated.slug },
  });

  return updated;
}

/** Everything still pointing at this record, so a delete cannot orphan a page. */
export async function findReferences(
  collection: AdminCollection,
  id: string
): Promise<ErrorDetail[]> {
  const entries = config(collection).referencedBy;
  if (entries.length === 0) return [];

  const found = await Promise.all(
    entries.map(async (entry) => {
      const referencing = await mongoose
        .model(entry.model)
        .find({ [entry.path]: id })
        .select(entry.label)
        .limit(20)
        .lean<Record<string, unknown>[]>();

      return referencing.map((doc) => ({
        path: `${entry.model}.${entry.path}`,
        message: String(doc[entry.label] ?? doc._id),
      }));
    })
  );

  return found.flat();
}

export async function deleteContent(
  collection: AdminCollection,
  id: string,
  context: ActorContext = {}
): Promise<void> {
  const model = modelFor(collection);
  const existing = await model.findById(id).lean<ContentDoc | null>();
  if (!existing) throw new NotFoundError(config(collection).label);

  const references = await findReferences(collection, id);
  if (references.length > 0) {
    throw new ConflictError(
      'This record is still referenced elsewhere. Remove those references first.',
      references
    );
  }

  // To Trash for 30 days, with its unpublished changes (ADR-075, ADR-077).
  await moveToTrash({
    entity: collection,
    originalId: id,
    label: contentLabel(collection, existing),
    data: { document: existing, draft: await findDraft(collection, id) },
    actorId: context.actorId ?? null,
  });
  await model.deleteOne({ _id: id });
  await deleteDraft(collection, id);

  invalidateEntity(config(collection).cacheEntity, existing.slug);
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.delete`,
    entity: config(collection).model,
    entityId: existing._id,
    meta: { slug: existing.slug },
  });
}

/** Set `order` from each id's position. Ids not listed keep their order. */
export async function reorderContent(
  collection: AdminCollection,
  ids: string[],
  context: ActorContext = {}
): Promise<void> {
  const model = modelFor(collection);

  const found = await model
    .find({ _id: { $in: ids } })
    .select('_id')
    .lean<{ _id: Types.ObjectId }[]>();
  if (found.length !== ids.length) {
    throw new NotFoundError(`One or more ${config(collection).label.toLowerCase()} records`);
  }

  await model.bulkWrite(
    ids.map((id, index) => ({
      updateOne: { filter: { _id: id }, update: { $set: { order: index } } },
    }))
  );

  invalidateEntity(config(collection).cacheEntity);
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.reorder`,
    entity: config(collection).model,
    meta: { count: ids.length },
  });
}
