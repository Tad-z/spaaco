import { z } from 'zod';
import { objectId } from './common.validator.js';
import { categoryKey } from './insight-category.validator.js';

/** Bulk changes, the unpublish options (ADR-094). */
export const bulkBody = z
  .object({
    ids: z.array(objectId).min(1).max(100),
    action: z.enum([
      'add_practice_area',
      'remove_practice_area',
      'add_topic',
      'remove_topic',
      'set_category',
      'unpublish',
    ]),
    practiceArea: objectId.optional(),
    topic: objectId.optional(),
    category: categoryKey.optional(),
  })
  .strict();

export const unpublishBody = z
  .object({
    redirect: z.enum(['listing', 'post', 'none']).default('listing'),
    redirectTo: objectId.optional(),
    removeFromFeatured: z.boolean().default(true),
    removeFromProfile: z.boolean().default(false),
  })
  .strict()
  .default({});
