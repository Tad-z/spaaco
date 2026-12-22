import mongoose from 'mongoose';
import type { Model } from 'mongoose';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import type { AdminCollection } from '../constants/content-collections.js';
import { ConflictError, ValidationError } from '../core/errors.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import { record } from './audit.service.js';
import { changedFields } from '../helpers/audit-diff.helper.js';
import { assertMediaKinds } from './media.service.js';
import {
  applyPublishedAt,
  assertInsightExclusives,
  getContent,
  listContent,
  setPublished,
  writeContentLive,
} from './content.service.js';
import type { ActorContext, ContentDoc, ListOptions } from './content.service.js';
import {
  cancelSchedule,
  deleteDraft,
  findDraft,
  findDrafts,
  saveDraft,
  scheduleDraft,
  toDraftState,
} from './draft.service.js';
import type { DraftDoc } from './draft.service.js';
import { recordVersion } from './version.service.js';
import { assertCategoriesExist } from './insight-category.service.js';
import { assertTopicsExist } from './topic.service.js';
import { permissionsFor } from './role.service.js';

/**
 * Drafts for the nine content collections (ADR-075).
 *
 * An item not yet live is edited in place, as before: nothing public can
 * change. Once it is live, an edit is checked as fully as a live write would
 * be, then kept as a draft holding just the changed fields, and reaches the
 * site when it is published, now or at a set time. The admin reads overlay
 * the draft and say so in `draftState`.
 */

const modelFor = (collection: AdminCollection): Model<unknown> =>
  mongoose.model(CONTENT_COLLECTIONS[collection].model) as unknown as Model<unknown>;

/** The stored item minus who touched it, which the history records itself. */
function contentSnapshot(doc: ContentDoc): Record<string, unknown> {
  const { __v: _v, createdBy: _createdBy, updatedBy: _updatedBy, ...data } = doc;
  return data;
}

const hasChanges = (draft: DraftDoc | null | undefined): draft is DraftDoc =>
  draft !== null && draft !== undefined && Object.keys(draft.data).length > 0;

/** The admin view of one item: the live document with its draft laid over it. */
function overlay(doc: ContentDoc, draft: DraftDoc | null | undefined): ContentDoc {
  if (!hasChanges(draft)) return { ...doc, draftState: toDraftState(draft) };

  return {
    ...doc,
    ...draft.data,
    revision: draft.revision,
    draftState: toDraftState(draft),
  };
}

export async function getContentForAdmin(
  collection: AdminCollection,
  id: string
): Promise<ContentDoc> {
  const doc = await getContent(collection, id);
  return overlay(doc, await findDraft(collection, id));
}

export async function listContentForAdmin(
  collection: AdminCollection,
  options: ListOptions
): Promise<{ items: ContentDoc[]; total: number }> {
  const { items, total } = await listContent(collection, options);
  const drafts = await findDrafts(
    collection,
    items.map((item) => item._id.toHexString())
  );

  return {
    items: items.map((item) => overlay(item, drafts.get(item._id.toHexString()))),
    total,
  };
}

/**
 * The checks a live write makes, made now so the editor hears about a problem
 * when saving rather than when publishing: media kinds, the insight pairs, the
 * date rule, and the model's own validators over the merged result.
 */
async function checkStagedEdit(
  collection: AdminCollection,
  live: ContentDoc,
  changes: Record<string, unknown>,
  context: ActorContext
): Promise<Record<string, unknown>> {
  const model = modelFor(collection);
  await assertMediaKinds(CONTENT_COLLECTIONS[collection].model, changes);
  if (collection === 'insights') {
    await assertInsightExclusives(model, live._id.toHexString(), changes);
    await assertCategoriesExist(changes.categories);
    await assertTopicsExist(changes.topics);
  }

  const { input } = await applyPublishedAt(model, live._id.toHexString(), changes, context);

  try {
    // `Model.validate` casts and runs the schema validators without saving.
    await model.validate({ ...(toPlainJson(live) as Record<string, unknown>), ...input });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      throw new ValidationError(
        'The changes are not valid',
        Object.entries(error.errors).map(([path, issue]) => ({ path, message: issue.message }))
      );
    }
    throw error;
  }

  return toPlainJson(input) as Record<string, unknown>;
}

/**
 * "You can keep editing until they open it" (I1-5, ADR-133): once the chosen
 * reviewer has opened a post in review, only they, or someone else who may
 * approve posts, can change it until it is sent back or approved.
 */
async function assertAuthorMayEdit(post: ContentDoc, context: ActorContext): Promise<void> {
  const review = post.review as
    { state?: string; openedAt?: Date | null; reviewer?: { user?: unknown } } | null | undefined;
  if (review?.state !== 'in_review' || !review.openedAt) return;
  if (context.actorId !== undefined && String(review.reviewer?.user) === String(context.actorId)) {
    return;
  }
  if ((await permissionsFor(context.role)).includes('publish_pages')) return;
  throw new ConflictError('The reviewer has opened this post, so it cannot be changed now', [
    { path: 'review', message: 'wait until it is sent back or approved' },
  ]);
}

/** Save an edit: in place before an item is live, as a draft after (ADR-075). */
export async function saveContent(
  collection: AdminCollection,
  id: string,
  expectedRevision: number,
  input: Record<string, unknown>,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const live = await getContent(collection, id);
  if (collection === 'insights') await assertAuthorMayEdit(live, context);
  const draft = await findDraft(collection, id);
  const before = overlay(live, draft);

  if (live.status !== 'published') {
    await writeContentLive(collection, id, expectedRevision, input, context);
    await recordSave(collection, before, input, context);
    return getContentForAdmin(collection, id);
  }

  const changes = { ...(draft?.data ?? {}), ...input };
  const checked = await checkStagedEdit(collection, live, changes, context);

  await saveDraft({
    entity: collection,
    key: id,
    data: checked,
    // A draft with no changes (a scheduled first publish) exists only for an
    // item not yet live, which is edited in place above, never staged.
    expectedRevision,
    liveRevision: live.revision,
    actorId: context.actorId ?? null,
  });
  await recordSave(collection, before, checked, context);

  return getContentForAdmin(collection, id);
}

/** The fields an edit changed, for the activity log (ADR-149); nothing if none. */
async function recordSave(
  collection: AdminCollection,
  before: ContentDoc,
  input: Record<string, unknown>,
  context: ActorContext
): Promise<void> {
  const fields = changedFields(before, input, Object.keys(input));
  if (fields.length === 0) return;
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.save`,
    entity: CONTENT_COLLECTIONS[collection].model,
    entityId: before._id,
    meta: { slug: before.slug },
    changedFields: fields,
  });
}

/**
 * Publish now, or schedule for `at` (ADR-075).
 *
 * Not yet live: any draft is applied, then it goes live (the first publish
 * stamps `publishedAt`, as before). Live: the draft is applied; with nothing
 * saved there is nothing to publish, a 409.
 */
export async function publishContent(
  collection: AdminCollection,
  id: string,
  at: Date | null,
  context: ActorContext = {},
  note: string | null = null
): Promise<ContentDoc> {
  const live = await getContent(collection, id);
  const draft = await findDraft(collection, id);
  const isLive = live.status === 'published';

  if (isLive && !hasChanges(draft)) {
    throw new ConflictError('There are no saved changes to publish');
  }

  if (at !== null && at.getTime() > Date.now()) {
    await scheduleDraft(collection, id, at, context.actorId, live.revision, note);
    await record({
      actor: context.actorId ?? null,
      action: `${collection}.schedule`,
      entity: CONTENT_COLLECTIONS[collection].model,
      entityId: live._id,
      meta: { slug: live.slug, at: at.toISOString() },
    });
    return getContentForAdmin(collection, id);
  }

  return applyDraftAndPublish(collection, id, context, note);
}

/**
 * Apply the draft and put the item live. The date rule was enforced when the
 * draft was saved, so the draft is applied with an admin's standing: whoever
 * presses Publish, or the scheduler, carries out an edit already allowed.
 */
export async function applyDraftAndPublish(
  collection: AdminCollection,
  id: string,
  context: ActorContext = {},
  note: string | null = null
): Promise<ContentDoc> {
  const live = await getContent(collection, id);
  const draft = await findDraft(collection, id);

  if (hasChanges(draft)) {
    await writeContentLive(collection, id, live.revision, draft.data, {
      actorId: context.actorId,
      role: 'super_admin',
    });
  }
  await deleteDraft(collection, id);

  if (live.status !== 'published') await setPublished(collection, id, true, context, false);

  // Every publish, first or not, is a version (ADR-076); a scheduled one
  // carries the note it was scheduled with.
  const published = await getContent(collection, id);
  const version = await recordVersion({
    entity: collection,
    key: id,
    data: contentSnapshot(published),
    actorId: context.actorId ?? null,
    note: note ?? draft?.note ?? null,
  });
  const fields = hasChanges(draft) ? Object.keys(draft.data) : [];
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.publish`,
    entity: CONTENT_COLLECTIONS[collection].model,
    entityId: live._id,
    meta: { slug: published.slug, changes: fields },
    changedFields: changedFields(live, published, fields),
    version,
  });

  return getContentForAdmin(collection, id);
}

export async function discardContentDraft(
  collection: AdminCollection,
  id: string,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const live = await getContent(collection, id);
  await deleteDraft(collection, id);
  await record({
    actor: context.actorId ?? null,
    action: `${collection}.discard`,
    entity: CONTENT_COLLECTIONS[collection].model,
    entityId: live._id,
    meta: { slug: live.slug },
  });
  return getContentForAdmin(collection, id);
}

export async function cancelContentSchedule(
  collection: AdminCollection,
  id: string,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const live = await getContent(collection, id);
  const draft = await findDraft(collection, id);

  // A schedule with no changes was only a time; cancelling it leaves nothing.
  if (draft && !hasChanges(draft)) await deleteDraft(collection, id);
  else await cancelSchedule(collection, id);

  await record({
    actor: context.actorId ?? null,
    action: `${collection}.unschedule`,
    entity: CONTENT_COLLECTIONS[collection].model,
    entityId: live._id,
    meta: { slug: live.slug },
  });
  return getContentForAdmin(collection, id);
}

/**
 * Take an item off the site. Any draft is folded into the stored item, which
 * is safe now that nothing of it is public, so an item that is not live never
 * carries a draft beside it.
 */
export async function unpublishContent(
  collection: AdminCollection,
  id: string,
  context: ActorContext = {}
): Promise<ContentDoc> {
  await setPublished(collection, id, false, context);

  const draft = await findDraft(collection, id);
  if (hasChanges(draft)) {
    const live = await getContent(collection, id);
    await writeContentLive(collection, id, live.revision, draft.data, {
      actorId: context.actorId,
      role: 'super_admin',
    });
  }
  await deleteDraft(collection, id);

  return getContentForAdmin(collection, id);
}
