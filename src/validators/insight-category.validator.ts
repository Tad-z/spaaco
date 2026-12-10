import { z } from 'zod';
import { CATEGORY_KEY_PATTERN } from '../constants/enums.js';

/** Insight categories (ADR-092). */

/** A category key, as posts and the public filter carry it. */
export const categoryKey = z.string().trim().regex(CATEGORY_KEY_PATTERN, 'not a category key');

const name = z.string().trim().min(1).max(80);
const description = z.string().trim().max(300).nullable();

export const createCategoryBody = z
  .object({ name, description: description.optional(), showInMenu: z.boolean().optional() })
  .strict();

export const updateCategoryBody = z
  .object({ name, description, showInMenu: z.boolean() })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'send at least one field' });

export type CreateCategoryBody = z.infer<typeof createCategoryBody>;
export type UpdateCategoryBody = z.infer<typeof updateCategoryBody>;
