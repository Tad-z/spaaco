import { z } from 'zod';
import { slug } from './common.validator.js';

/** A copy of a practice area (ADR-086). */
export const duplicatePracticeAreaBody = z
  .object({
    title: z.string().trim().min(1).max(200),
    slug: slug.optional(),
    copyContent: z.boolean().default(true),
  })
  .strict();

/** Where an archived area's address goes: a path on the site (ADR-086). */
export const archivePracticeAreaBody = z
  .object({
    redirectTo: z
      .string()
      .trim()
      .max(300)
      .regex(/^\/[^/]/u, 'must be a path on the site, starting with /')
      .or(z.literal('/'))
      .default('/practice-areas'),
  })
  .strict()
  .default({});

export type DuplicatePracticeAreaBody = z.infer<typeof duplicatePracticeAreaBody>;
