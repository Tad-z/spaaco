import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IBrokenLink, ILinkReport } from '../interfaces/link-report.interface.js';
import { BROKEN_LINK_REASONS } from '../constants/enums.js';

const sub = { _id: false, versionKey: false } as const;

const brokenLinkSchema = new Schema<IBrokenLink>(
  {
    url: { type: String, required: true, maxlength: 2048 },
    reason: { type: String, required: true, enum: BROKEN_LINK_REASONS.values },
    // Mixed: a place's `collection` key is a name Mongoose reserves on a schema.
    places: { type: Schema.Types.Mixed, default: [] },
  },
  sub
);

/** The nightly broken-links report (ADR-097): a single document. */
const linkReportSchema = new Schema<ILinkReport>(
  {
    key: { type: String, required: true, unique: true, enum: ['media'], default: 'media' },
    checkedAt: { type: Date, required: true },
    skipped: { type: Number, default: 0 },
    brokenLinks: { type: [brokenLinkSchema], default: [] },
  },
  { strict: 'throw', versionKey: false }
);

export const LinkReport: Model<ILinkReport> = model<ILinkReport>('LinkReport', linkReportSchema);
