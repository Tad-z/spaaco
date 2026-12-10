import { z } from 'zod';
import { link, mediaIdList, objectIdRef, seo } from '../common.validator.js';

/**
 * The Responsible Business landing. Its stories are `GET /stories` (ADR-121);
 * the sections added by ADR-123 are optional, so a page saved before them is
 * still a valid write.
 */
export const responsibleBusinessPageSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    images: mediaIdList,
    backLink: link,
    intro: z.string().trim().max(600).nullable().optional(),
    impactSummary: z
      .object({ measures: z.array(z.string().trim().min(1).max(80)).max(8) })
      .strict()
      .nullable()
      .optional(),
    featuredStory: z
      .object({ story: objectIdRef, showOnHome: z.boolean() })
      .strict()
      .nullable()
      .optional(),
    partnerWithUs: z
      .object({
        headline: z.string().trim().min(1).max(200),
        text: z.string().trim().max(1000).nullable(),
        cta: link.nullable(),
      })
      .strict()
      .nullable()
      .optional(),
    seo,
  })
  .strict();

export type ResponsibleBusinessPageInput = z.infer<typeof responsibleBusinessPageSchema>;
