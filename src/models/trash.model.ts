import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { ITrash } from '../interfaces/trash.interface.js';

/**
 * Trash (ADR-077). `data` is Mixed: it holds another model's stored document
 * as it was, so restoring re-inserts exactly what was removed. Media ids in it
 * are not uses; a restore checks that the files it needs are in the library.
 *
 * No TTL index: a purged media item must also lose its stored file, which
 * only the daily job (`jobs/trash-purge.job.ts`) can do.
 */
const trashSchema = new Schema<ITrash>(
  {
    entity: { type: String, required: true, maxlength: 40 },
    originalId: { type: String, required: true, maxlength: 120 },
    label: { type: String, required: true, maxlength: 400 },
    data: { type: Schema.Types.Mixed, required: true, default: {} },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    deletedAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, strict: 'throw', minimize: false }
);

// The list, newest first; and the purge job's query.
trashSchema.index({ deletedAt: -1 });
trashSchema.index({ expiresAt: 1 });

export const Trash: Model<ITrash> = model<ITrash>('Trash', trashSchema);
