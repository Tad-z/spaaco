import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { ITopic } from '../interfaces/topic.interface.js';

/** The Topics list editors manage (ADR-155). Live at once: there is nothing to publish. */
const topicSchema = new Schema<ITopic>(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    slug: { type: String, required: true, unique: true, maxlength: 90 },
    order: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, strict: 'throw' }
);

topicSchema.index({ order: 1, name: 1 });

export const Topic: Model<ITopic> = model<ITopic>('Topic', topicSchema);
