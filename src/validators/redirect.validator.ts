import { z } from 'zod';
import { REDIRECT_SOURCES } from '../constants/enums.js';
import { pagination } from './common.validator.js';

/**
 * Redirect requests (ADR-083). The shape is checked here; whether `from` is a
 * usable path and `to` a path or http(s) URL is decided by the service, which
 * owns the normal form both are stored in.
 */

const link = z.string().trim().min(1).max(2048);
const type = z.union([z.literal(301), z.literal(302)]);
const note = z.string().trim().max(300).nullable();

export const createRedirectBody = z
  .object({ from: link, to: link, type: type.default(301), note: note.optional() })
  .strict();

export const updateRedirectBody = z
  .object({ from: link, to: link, type, note })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'send at least one field' });

export const listRedirectsQuery = pagination.extend({
  q: z.string().trim().max(200).optional(),
  source: z.enum(REDIRECT_SOURCES.values).optional(),
});

export const resolveRedirectQuery = z.object({ path: z.string().min(1).max(2048) });

export type CreateRedirectBody = z.infer<typeof createRedirectBody>;
export type UpdateRedirectBody = z.infer<typeof updateRedirectBody>;
export type ListRedirectsQuery = z.infer<typeof listRedirectsQuery>;
