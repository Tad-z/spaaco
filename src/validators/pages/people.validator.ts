import { z } from 'zod';
import { hero, sectionHeader, seo } from '../common.validator.js';
import { DIRECTORY_GROUPS } from '../../constants/enums.js';

/**
 * The directory's groups: each of the four once, in the order they show, under
 * the firm's own label (ADR-087). Left out, the defaults apply.
 */
const groups = z
  .array(
    z.object({ value: z.enum(DIRECTORY_GROUPS), label: z.string().trim().min(1).max(60) }).strict()
  )
  .length(DIRECTORY_GROUPS.length)
  .refine((list) => new Set(list.map((group) => group.value)).size === list.length, {
    message: 'list each group once',
  });

const directorySection = sectionHeader
  .extend({
    groups: groups.nullable().optional(),
    card: z
      .object({ showTitle: z.boolean(), showPracticeAreas: z.boolean() })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

/** The attorney grid itself comes from `GET /people`, not from this document. */
export const peoplePageSchema = z.object({ hero, directorySection, seo }).strict();

export type PeoplePageInput = z.infer<typeof peoplePageSchema>;
