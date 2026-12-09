import type { Types } from 'mongoose';
import { ConflictError } from '../core/errors.js';
import { Draft } from '../models/index.js';
import type { IDraft } from '../interfaces/draft.interface.js';

/**
 * The draft store (ADR-075): unpublished changes to live records.
 *
 * This file only keeps drafts. Deciding *when* a write is staged, and applying
 * a draft to the live record, belong to the service that owns that record
 * (`singleton.service.ts`, `content.service.ts`), because only it knows how to
 * validate and save its own shape.
 *
 * Revisions: a draft continues its live record's counter. The first save
 * expects the live revision and creates the draft at live + 1; later saves
 * expect the draft's revision. So `If-Match` stays one number whichever the
 * editor is looking at, and two editors saving the same draft still get a 409.
 */

export type DraftDoc = IDraft & { _id: Types.ObjectId };

/** The read-only summary every admin response carries. */
export interface DraftStateView {
  readonly hasDraft: boolean;
  readonly savedAt: string | null;
  readonly savedBy: string | null;
  readonly scheduledFor: string | null;
}

export const NO_DRAFT: DraftStateView = {
  hasDraft: false,
  savedAt: null,
  savedBy: null,
  scheduledFor: null,
};

export function toDraftState(draft: DraftDoc | null | undefined): DraftStateView {
  if (!draft) return NO_DRAFT;

  return {
    hasDraft: true,
    savedAt: draft.savedAt.toISOString(),
    savedBy: draft.savedBy ? draft.savedBy.toString() : null,
    scheduledFor: draft.scheduledFor ? draft.scheduledFor.toISOString() : null,
  };
}

export async function findDraft(entity: string, key: string): Promise<DraftDoc | null> {
  return Draft.findOne({ entity, key }).lean<DraftDoc | null>();
}

/** Drafts for many records of one kind, keyed by record, in one query. */
export async function findDrafts(
  entity: string,
  keys: readonly string[]
): Promise<Map<string, DraftDoc>> {
  if (keys.length === 0) return new Map();
  const drafts = await Draft.find({ entity, key: { $in: [...keys] } }).lean<DraftDoc[]>();
  return new Map(drafts.map((draft) => [draft.key, draft]));
}

const conflict = (current: number): ConflictError =>
  new ConflictError('This record changed since you loaded it. Reload and reapply your changes.', [
    { path: 'revision', message: `current revision is ${String(current)}` },
  ]);

export interface SaveDraftInput {
  readonly entity: string;
  readonly key: string;
  readonly data: Record<string, unknown>;
  /** The revision the editor read: the draft's, or the live one when there is none. */
  readonly expectedRevision: number;
  /** The live record's revision now, for a first save. */
  readonly liveRevision: number;
  readonly actorId?: Types.ObjectId | null;
}

/**
 * Save the draft over the revision the editor read, atomically.
 *
 * A first save is an insert guarded by the unique `{ entity, key }` index, so
 * two editors starting a draft at once cannot both win either.
 */
export async function saveDraft(input: SaveDraftInput): Promise<DraftDoc> {
  const existing = await findDraft(input.entity, input.key);
  const now = new Date();

  if (existing) {
    const updated = await Draft.findOneAndUpdate(
      { _id: existing._id, revision: input.expectedRevision },
      {
        $set: { data: input.data, savedBy: input.actorId ?? null, savedAt: now },
        $inc: { revision: 1 },
      },
      { new: true }
    ).lean<DraftDoc | null>();
    if (updated) return updated;

    const current = await findDraft(input.entity, input.key);
    throw conflict(current?.revision ?? input.liveRevision);
  }

  if (input.expectedRevision !== input.liveRevision) throw conflict(input.liveRevision);

  try {
    const created = await Draft.create({
      entity: input.entity,
      key: input.key,
      data: input.data,
      revision: input.liveRevision + 1,
      savedBy: input.actorId ?? null,
      savedAt: now,
    });
    return created.toObject();
  } catch (error) {
    // Somebody else's first save landed between our read and our insert.
    if ((error as { code?: unknown }).code === 11000) {
      const current = await findDraft(input.entity, input.key);
      throw conflict(current?.revision ?? input.liveRevision);
    }
    throw error;
  }
}

export async function deleteDraft(entity: string, key: string): Promise<void> {
  await Draft.deleteOne({ entity, key });
}

/**
 * Mark the draft to go live at `at`, creating an empty one when there is no
 * draft: an unpublished item scheduled for its first publish has no changes
 * to carry, only a time.
 */
export async function scheduleDraft(
  entity: string,
  key: string,
  at: Date,
  actorId: Types.ObjectId | null | undefined,
  liveRevision: number,
  note: string | null = null
): Promise<DraftDoc> {
  const updated = await Draft.findOneAndUpdate(
    { entity, key },
    {
      $set: { scheduledFor: at, scheduledBy: actorId ?? null, note },
      $setOnInsert: {
        data: {},
        revision: liveRevision + 1,
        savedBy: actorId ?? null,
        savedAt: new Date(),
      },
    },
    { new: true, upsert: true }
  ).lean<DraftDoc | null>();

  // An upsert always returns the document; the guard satisfies the type.
  if (!updated) throw new ConflictError('The draft could not be scheduled');
  return updated;
}

/** Stop a draft going live by itself; the changes stay. */
export async function cancelSchedule(entity: string, key: string): Promise<void> {
  await Draft.updateOne({ entity, key }, { $set: { scheduledFor: null, scheduledBy: null } });
}

/** Drafts whose time has come, oldest first, for the scheduler. */
export async function dueDrafts(now: Date, limit = 50): Promise<DraftDoc[]> {
  return Draft.find({ scheduledFor: { $type: 'date', $lte: now } })
    .sort({ scheduledFor: 1 })
    .limit(limit)
    .lean<DraftDoc[]>();
}
