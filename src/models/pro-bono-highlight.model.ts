import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IProBonoHighlight } from '../interfaces/pro-bono-highlight.interface.js';
import { contentPlugin } from './plugins/content.plugin.js';

/** Pro bono highlights on Responsible Business; never names a client (ADR-122). */
const proBonoHighlightSchema = new Schema<IProBonoHighlight>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    practiceArea: { type: Schema.Types.ObjectId, ref: 'PracticeArea', default: null },
    summary: { type: String, required: true, trim: true, maxlength: 600 },
    beneficiary: { type: String, default: null, trim: true, maxlength: 200 },
    year: { type: Number, required: true, min: 1967, max: 2200 },
  },
  { timestamps: true, strict: 'throw' }
);

proBonoHighlightSchema.plugin(contentPlugin, { source: 'title' });

proBonoHighlightSchema.index({ status: 1, order: 1 });

export const ProBonoHighlight: Model<IProBonoHighlight> = model<IProBonoHighlight>(
  'ProBonoHighlight',
  proBonoHighlightSchema
);
