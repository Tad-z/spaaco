import { z } from 'zod';
import { objectId } from './common.validator.js';
import { categoryKey } from './insight-category.validator.js';

/** The review workflow (ADR-093). */

export const submitBody = z
  .object({ reviewer: objectId, note: z.string().trim().max(1000).nullable().optional() })
  .strict();

export const commentBody = z
  .object({
    quote: z.string().trim().min(1).max(2000),
    body: z.string().trim().min(1).max(2000),
  })
  .strict();

export const commentParams = z.object({ id: objectId, commentId: objectId });

export const resolveCommentBody = z.object({ resolved: z.boolean() }).strict();

export const sendBackBody = z.object({ message: z.string().trim().min(1).max(2000) }).strict();

export const approveBody = z
  .object({
    at: z.string().datetime({ offset: true }).nullable().optional(),
    notifyAuthor: z.boolean().default(true),
    // "Show on Home in Recent Publications" (I4-3, ADR-133).
    showOnHome: z.boolean().optional(),
  })
  .strict()
  .default({});

/** Bulk changes, the unpublish options (ADR-094). */
export const bulkBody = z
  .object({
    ids: z.array(objectId).min(1).max(100),
    action: z.enum(['add_practice_area', 'remove_practice_area', 'set_category', 'unpublish']),
    practiceArea: objectId.optional(),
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
