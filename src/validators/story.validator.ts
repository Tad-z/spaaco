import { z } from 'zod';
import { objectId, pagination, slug } from './common.validator.js';

/** The public stories grid: filter by a cause's slug and by year (ADR-121). */
export const listStoriesQuery = pagination.extend({
  cause: slug.optional(),
  year: z.coerce.number().int().min(1967).max(2200).optional(),
});

/** Tag stories with one cause or one partner (designs S5-3, S6-2). */
export const tagStoriesBody = z
  .object({
    stories: z.array(objectId).min(1).max(100),
    cause: objectId.optional(),
    partner: objectId.optional(),
  })
  .strict()
  .refine((value) => (value.cause === undefined) !== (value.partner === undefined), {
    message: 'send exactly one of cause and partner',
  });

/** Move an older Insights post into a story (design S11). */
export const moveFromInsightBody = z
  .object({
    causes: z.array(objectId).max(10).default([]),
    partners: z.array(objectId).max(20).default([]),
    redirect: z.boolean().default(true),
    removeFromInsights: z.boolean().default(true),
  })
  .strict();

export type ListStoriesQuery = z.infer<typeof listStoriesQuery>;
