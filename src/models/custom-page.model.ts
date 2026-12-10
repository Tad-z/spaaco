import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { ICustomPage } from '../interfaces/custom-page.interface.js';
import { CUSTOM_PAGE_TEMPLATES, MENU_PLACEMENTS } from '../constants/enums.js';
import { RESERVED_PAGE_SLUGS } from '../constants/navigation.js';
import { contentPlugin } from './plugins/content.plugin.js';
import { seoSchema } from './schemas/common.schemas.js';
import { librarySectionSchema } from './schemas/section-library.schemas.js';

/** A page the firm adds, at `/{slug}`, built from the section library (ADR-103). */
const customPageSchema = new Schema<ICustomPage>(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    template: { type: String, required: true, enum: CUSTOM_PAGE_TEMPLATES, default: 'blank' },
    menuPlacement: { type: String, required: true, enum: MENU_PLACEMENTS, default: 'none' },
    menuParent: { type: String, default: null, trim: true, maxlength: 2048 },
    sections: { type: [librarySectionSchema], default: [] },
    seo: { type: seoSchema, default: () => ({}) },
  },
  { timestamps: true, strict: 'throw' }
);

customPageSchema.plugin(contentPlugin, { source: 'name' });

// Served at the top level, so it may not take an address the site uses.
customPageSchema
  .path('slug')
  .validate(
    (value: string) => !RESERVED_PAGE_SLUGS.includes(value),
    'that address is already used by the site'
  );

customPageSchema.index({ status: 1, order: 1 });

export const CustomPage: Model<ICustomPage> = model<ICustomPage>('CustomPage', customPageSchema);
