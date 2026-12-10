import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IPartner } from '../interfaces/partner.interface.js';
import { contentPlugin } from './plugins/content.plugin.js';

/** Partner organisations: the logo strip, and picked on stories (ADR-121). */
const partnerSchema = new Schema<IPartner>(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    logo: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    website: { type: String, default: null, trim: true, maxlength: 2048 },
    description: { type: String, default: null, trim: true, maxlength: 300 },
  },
  { timestamps: true, strict: 'throw' }
);

partnerSchema.plugin(contentPlugin, { source: 'name' });

partnerSchema.index({ status: 1, order: 1 });

export const Partner: Model<IPartner> = model<IPartner>('Partner', partnerSchema);
