import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IRedirect, IRedirectHit } from '../interfaces/redirect.interface.js';
import { REDIRECT_SOURCES } from '../constants/enums.js';
import { REDIRECTS } from '../config/constants.js';

const hitSchema = new Schema<IRedirectHit>(
  {
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    count: { type: Number, required: true, min: 0 },
  },
  { _id: false, versionKey: false }
);

const redirectSchema = new Schema<IRedirect>(
  {
    from: { type: String, required: true, unique: true, maxlength: 2048 },
    to: { type: String, required: true, maxlength: 2048 },
    type: { type: Number, required: true, enum: REDIRECTS.types, default: 301 },
    source: { type: String, required: true, enum: REDIRECT_SOURCES.values, default: 'manual' },
    note: { type: String, default: null, trim: true, maxlength: 300 },
    hits: { type: [hitSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, strict: 'throw' }
);

redirectSchema.index({ createdAt: -1 });
// Rewriting the redirects that point at a path that has just moved.
redirectSchema.index({ to: 1 });

export const Redirect: Model<IRedirect> = model<IRedirect>('Redirect', redirectSchema);
