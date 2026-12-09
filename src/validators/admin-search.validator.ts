import { z } from 'zod';
import { SEARCH } from '../config/constants.js';

/** The link picker's query (ADR-082); the admin search reuses `searchQuery`. */
export const linkTargetsQuery = z.object({
  q: z.string().trim().max(SEARCH.maxQueryLength).optional(),
  type: z.enum(['page', 'section', 'practice_area', 'person', 'insight']).optional(),
});

export type LinkTargetsQuery = z.infer<typeof linkTargetsQuery>;
