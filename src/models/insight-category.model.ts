import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IInsightCategory } from '../interfaces/insight-category.interface.js';
import { CATEGORY_KEY_PATTERN } from '../constants/enums.js';

const insightCategorySchema = new Schema<IInsightCategory>(
  {
    key: { type: String, required: true, unique: true, match: CATEGORY_KEY_PATTERN },
    name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    description: { type: String, default: null, trim: true, maxlength: 300 },
    showInMenu: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, strict: 'throw' }
);

insightCategorySchema.index({ order: 1, name: 1 });

export const InsightCategory: Model<IInsightCategory> = model<IInsightCategory>(
  'InsightCategory',
  insightCategorySchema
);
