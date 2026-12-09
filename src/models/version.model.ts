import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IVersion } from '../interfaces/version.interface.js';

/**
 * Version history: a snapshot per publish (ADR-076).
 *
 * `data` is Mixed for the same reason a draft's is: it holds another model's
 * shape. Media ids inside it are not counted as uses, so a file deleted since
 * leaves an old version with a reference that reads as empty, and restoring
 * that version is checked like any edit.
 */
const versionSchema = new Schema<IVersion>(
  {
    entity: { type: String, required: true, maxlength: 40 },
    key: { type: String, required: true, maxlength: 80 },
    number: { type: Number, required: true, min: 1 },
    data: { type: Schema.Types.Mixed, required: true, default: {} },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    publishedAt: { type: Date, required: true, default: Date.now },
    note: { type: String, default: null, trim: true, maxlength: 200 },
  },
  { timestamps: true, strict: 'throw', minimize: false }
);

// One number per record, and the history list's query: newest first.
versionSchema.index({ entity: 1, key: 1, number: -1 }, { unique: true });

export const Version: Model<IVersion> = model<IVersion>('Version', versionSchema);
