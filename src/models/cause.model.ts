import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { ICause } from '../interfaces/cause.interface.js';
import { contentPlugin } from './plugins/content.plugin.js';

/** The causes Responsible Business stories are tagged and filtered by (ADR-121). */
const causeSchema = new Schema<ICause>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    icon: { type: String, default: null, trim: true, maxlength: 40 },
    description: { type: String, default: null, trim: true, maxlength: 300 },
  },
  { timestamps: true, strict: 'throw' }
);

causeSchema.plugin(contentPlugin, { source: 'name' });

causeSchema.index({ status: 1, order: 1 });

export const Cause: Model<ICause> = model<ICause>('Cause', causeSchema);
