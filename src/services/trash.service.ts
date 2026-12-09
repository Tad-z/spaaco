import type { Types } from 'mongoose';
import { TRASH_RETENTION_DAYS } from '../config/constants.js';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import type { AdminCollection } from '../constants/content-collections.js';
import { NotFoundError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { Trash } from '../models/index.js';
import { publicStorage } from '../integrations/storage/public/index.js';
import { record } from './audit.service.js';
import type { ITrash } from '../interfaces/trash.interface.js';
import type { IUser } from '../interfaces/user.interface.js';
import type { MediaKind } from '../types/api.js';

/**
 * Trash (ADR-077): what was deleted, kept for 30 days.
 *
 * Deleting moves the stored document here and removes the original, so every
 * existing query keeps working without a "deleted" filter. Restoring lives in
 * `trash-restore.service.ts`; purging, here, is the only place a media file's
 * stored file is finally removed.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export type TrashDoc = Omit<ITrash, 'deletedBy'> & {
  _id: Types.ObjectId;
  deletedBy: Pick<IUser, '_id' | 'username' | 'name'> | null;
};

export interface MoveToTrashInput {
  readonly entity: string;
  readonly originalId: string;
  readonly label: string;
  readonly data: Record<string, unknown>;
  readonly actorId?: Types.ObjectId | null;
}

export async function moveToTrash(input: MoveToTrashInput, now = new Date()): Promise<void> {
  await Trash.create({
    entity: input.entity,
    originalId: input.originalId,
    label: input.label.slice(0, 400) || input.originalId,
    data: input.data,
    deletedBy: input.actorId ?? null,
    deletedAt: now,
    expiresAt: new Date(now.getTime() + TRASH_RETENTION_DAYS * DAY_MS),
  });
}

/** What the Trash list calls a content item: its title, name or question. */
export function contentLabel(collection: AdminCollection, doc: Record<string, unknown>): string {
  if (collection === 'people') {
    return [doc.firstName, doc.lastName].filter((part) => typeof part === 'string').join(' ');
  }
  const field = CONTENT_COLLECTIONS[collection].searchFields[0] ?? 'slug';
  const value = doc[field];
  if (typeof value === 'string') return value;
  return typeof doc.slug === 'string' ? doc.slug : '';
}

export async function listTrash(
  page: number,
  pageSize: number
): Promise<{ items: TrashDoc[]; total: number }> {
  const [items, total] = await Promise.all([
    Trash.find({})
      .select('-data')
      .sort({ deletedAt: -1 })
      .skip(toSkip(page, pageSize))
      .limit(pageSize)
      .populate('deletedBy', 'username name')
      .lean<TrashDoc[]>(),
    Trash.countDocuments({}),
  ]);
  return { items, total };
}

export async function getTrashItem(id: string): Promise<TrashDoc> {
  const item = await Trash.findById(id).lean<TrashDoc | null>();
  if (!item) throw new NotFoundError('Trash item');
  return item;
}

export async function removeTrashItem(id: Types.ObjectId | string): Promise<void> {
  await Trash.deleteOne({ _id: id });
}

/** A media item's stored file. Failures are logged: the record is gone either way. */
async function removeStoredFile(item: TrashDoc): Promise<void> {
  if (item.entity !== 'media') return;
  const document = item.data.document as { storageKey?: unknown; kind?: unknown } | undefined;
  if (typeof document?.storageKey !== 'string') return;

  try {
    await publicStorage().remove(document.storageKey, document.kind as MediaKind | undefined);
  } catch (error) {
    logger.warn({ err: error, storageKey: document.storageKey }, 'could not remove a stored file');
  }
}

async function purge(item: TrashDoc, actorId: Types.ObjectId | null): Promise<void> {
  await removeStoredFile(item);
  await removeTrashItem(item._id);
  await record({
    actor: actorId,
    action: 'trash.purge',
    entity: item.entity,
    meta: { originalId: item.originalId, label: item.label },
  });
}

/** Delete one item for good, now. */
export async function purgeTrashItem(
  id: string,
  context: { readonly actorId?: Types.ObjectId } = {}
): Promise<void> {
  await purge(await getTrashItem(id), context.actorId ?? null);
}

/** Everything whose 30 days are up, for the daily job. */
export async function purgeExpiredTrash(now: Date = new Date()): Promise<number> {
  const expired = await Trash.find({ expiresAt: { $lte: now } }).lean<TrashDoc[]>();
  for (const item of expired) await purge(item, null);
  return expired.length;
}
