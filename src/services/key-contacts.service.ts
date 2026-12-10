import type { Types } from 'mongoose';
import { Person, PracticeArea } from '../models/index.js';
import { invalidateEntity } from './cache.service.js';
import type { AdminCollection } from '../constants/content-collections.js';

/**
 * Key contacts and profiles kept in step (ADR-086). Adding someone to an
 * area's key contacts adds the area to their profile, and removing them takes
 * it off; a profile that drops an area drops out of its key contacts. Both
 * sides are written to the stored documents directly, without a revision bump,
 * so a draft an editor has open elsewhere is not turned into a conflict.
 */

/** The links a write is about to change: undefined when it changes none. */
export type KeyContactsBefore = Types.ObjectId[] | undefined;

const ids = (value: unknown): Types.ObjectId[] =>
  Array.isArray(value) ? (value as Types.ObjectId[]) : [];

const minus = (a: Types.ObjectId[], b: Types.ObjectId[]): Types.ObjectId[] => {
  const drop = new Set(b.map(String));
  return a.filter((id) => !drop.has(String(id)));
};

/** The other side's ids before a write, when the write touches them. */
export async function readBeforeSync(
  collection: AdminCollection,
  id: string,
  data: Record<string, unknown>
): Promise<KeyContactsBefore> {
  if (collection === 'practice-areas' && data.keyContacts !== undefined) {
    const area = await PracticeArea.findById(id).select('keyContacts').lean();
    return ids(area?.keyContacts);
  }
  if (collection === 'people' && data.practiceAreas !== undefined) {
    const person = await Person.findById(id).select('practiceAreas').lean();
    return ids(person?.practiceAreas);
  }
  return undefined;
}

/**
 * Applies the other side of a write. `before` is null for a new document and
 * undefined when the write did not touch the links.
 */
export async function syncAfterWrite(
  collection: AdminCollection,
  doc: Record<string, unknown> & { _id: Types.ObjectId },
  before: KeyContactsBefore | null
): Promise<void> {
  if (before === undefined) return;

  if (collection === 'practice-areas') {
    const after = ids(doc.keyContacts);
    const added = minus(after, before ?? []);
    const removed = minus(before ?? [], after);
    if (added.length === 0 && removed.length === 0) return;

    await Person.updateMany({ _id: { $in: added } }, { $addToSet: { practiceAreas: doc._id } });
    await Person.updateMany({ _id: { $in: removed } }, { $pull: { practiceAreas: doc._id } });
    invalidateEntity('person');
    return;
  }

  if (collection === 'people') {
    const removed = minus(before ?? [], ids(doc.practiceAreas));
    if (removed.length === 0) return;

    await PracticeArea.updateMany({ _id: { $in: removed } }, { $pull: { keyContacts: doc._id } });
    invalidateEntity('practiceArea');
  }
}
