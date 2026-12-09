import type { Types } from 'mongoose';
import type { TrashEntity, TrashItem, TrashRestoreResult } from '../types/api.js';
import type { IUser } from '../interfaces/user.interface.js';
import { toActor } from './version.serializer.js';

/** Trash list entries and restore results (ADR-077). */

export interface TrashSource {
  readonly _id: Types.ObjectId;
  readonly entity: string;
  readonly originalId: string;
  readonly label: string;
  readonly deletedBy: Pick<IUser, '_id' | 'username' | 'name'> | null;
  readonly deletedAt: Date;
  readonly expiresAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days left, rounded up, so "expires in 3 hours" reads as 1 day left, not 0. */
export const daysLeft = (expiresAt: Date, now: Date): number =>
  Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS));

// The entity is written only by the services, from the same list the spec enumerates.
const asEntity = (entity: string): TrashEntity => entity as TrashEntity;

export const toTrashItem = (item: TrashSource, now: Date = new Date()): TrashItem => ({
  id: item._id.toHexString(),
  entity: asEntity(item.entity),
  originalId: item.originalId,
  label: item.label,
  deletedBy: toActor(item.deletedBy),
  deletedAt: item.deletedAt.toISOString(),
  expiresAt: item.expiresAt.toISOString(),
  daysLeft: daysLeft(item.expiresAt, now),
});

export const toTrashRestoreResult = (restored: {
  entity: string;
  originalId: string;
}): TrashRestoreResult => ({ entity: asEntity(restored.entity), originalId: restored.originalId });
