import { z } from 'zod';
import { categoryKey } from './insight-category.validator.js';
import { pagination, slug } from './common.validator.js';

export const listInsightsQuery = pagination.extend({
  category: categoryKey.optional(),
  practiceArea: slug.optional(),
  // A topic's slug (ADR-155).
  topic: slug.optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
});

export const insightSlugParams = z.object({ slug });

export type ListInsightsQuery = z.infer<typeof listInsightsQuery>;
