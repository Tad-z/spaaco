import { z } from 'zod';
import { PERSON_ROLE_FILTERS } from '../constants/enums.js';
import { objectId, pagination, slug } from './common.validator.js';
import { LEAVER_POSTS } from '../constants/enums.js';

/**
 * `role` is a tab, not strictly the stored role: `management`, `partner` and
 * `associate` are groups (ADR-068).
 */
export const listPeopleQuery = pagination.extend({
  role: z.enum(PERSON_ROLE_FILTERS).optional(),
  // The "Practice Area" dropdown; combines with `role` (ADR-054).
  practiceArea: slug.optional(),
  sort: z.enum(['seniority', 'name_asc', 'name_desc']).default('seniority'),
});

export const personSlugParams = z.object({ slug });

export type ListPeopleQuery = z.infer<typeof listPeopleQuery>;
export type PersonSlugParams = z.infer<typeof personSlugParams>;

/**
 * Marking someone as a leaver (ADR-087). `posts` says what happens to their
 * bylines: keep their name, move them to `reassignTo`, or credit the firm.
 */
export const leaveBody = z
  .object({
    posts: z.enum(LEAVER_POSTS),
    reassignTo: objectId.optional(),
    removeKeyContact: z.boolean().default(true),
    removeFromHome: z.boolean().default(true),
    redirect: z.boolean().default(true),
  })
  .strict()
  .refine((value) => (value.posts === 'reassign') === (value.reassignTo !== undefined), {
    path: ['reassignTo'],
    message: 'reassignTo is required with posts "reassign", and only then',
  });

export type LeaveBody = z.infer<typeof leaveBody>;
