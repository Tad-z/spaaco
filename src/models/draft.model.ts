import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IDraft } from '../interfaces/draft.interface.js';

/**
 * Unpublished changes, one per live record at most (ADR-075).
 *
 * `data` is Mixed on purpose: it holds another model's editable shape, which
 * that model's own validation checks when the draft is saved and again when
 * it is published. Media ids inside it are found by `media.service.ts`, which
 * walks the registry over `data.<path>`.
 */
const draftSchema = new Schema<IDraft>(
  {
    entity: { type: String, required: true, maxlength: 40 },
    key: { type: String, required: true, maxlength: 80 },
    data: { type: Schema.Types.Mixed, required: true, default: {} },
    revision: { type: Number, required: true, min: 1 },
    savedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    savedAt: { type: Date, required: true, default: Date.now },
    scheduledFor: { type: Date, default: null },
    scheduledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // The change note a scheduled publish carries into the history (ADR-076).
    note: { type: String, default: null, trim: true, maxlength: 200 },
  },
  // `minimize: false` keeps an empty `data` (a scheduled first publish with
  // no edits), which Mongoose would otherwise drop and fail `required`.
  { timestamps: true, strict: 'throw', minimize: false }
);

draftSchema.index({ entity: 1, key: 1 }, { unique: true });
// The scheduler's query: due drafts only, so the index skips the rest.
draftSchema.index(
  { scheduledFor: 1 },
  { partialFilterExpression: { scheduledFor: { $type: 'date' } } }
);

export const Draft: Model<IDraft> = model<IDraft>('Draft', draftSchema);
