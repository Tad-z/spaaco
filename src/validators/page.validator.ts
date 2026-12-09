import { z } from 'zod';
import { PAGE_KEYS } from '../constants/enums.js';

export const pageKeyParams = z.object({ key: z.enum(PAGE_KEYS.values) });

/** A section of a page, as its `layout` names it (ADR-078); an unknown one is a 404. */
export const pageSectionParams = pageKeyParams.extend({
  section: z
    .string()
    .regex(/^[a-zA-Z]+$/)
    .max(60),
});

export type PageKeyParams = z.infer<typeof pageKeyParams>;
