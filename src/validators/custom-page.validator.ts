import { z } from 'zod';

/** Unpublishing a custom page: where its address goes, or nowhere (ADR-103). */
export const archiveCustomPageBody = z
  .object({
    redirectTo: z
      .string()
      .trim()
      .max(300)
      .regex(/^\/[^/]/u, 'must be a path on the site, starting with /')
      .or(z.literal('/'))
      .nullable()
      .default(null),
  })
  .strict()
  .default({});

export type ArchiveCustomPageBody = z.infer<typeof archiveCustomPageBody>;
