import { z } from 'zod';
import { objectId, objectIdRef } from './common.validator.js';

/** Guest authors (ADR-087): a byline, an organisation and an optional photo. */

const name = z.string().trim().min(1).max(120);
const organisation = z.string().trim().max(160).nullable();

export const createGuestAuthorBody = z
  .object({ name, organisation: organisation.optional(), photo: objectIdRef.optional() })
  .strict();

export const updateGuestAuthorBody = z
  .object({ name, organisation, photo: objectIdRef })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'send at least one field' });

/** Their posts move to `person`; the guest is removed unless `keepGuest` is set. */
export const linkGuestAuthorBody = z
  .object({ person: objectId, keepGuest: z.boolean().default(false) })
  .strict();

export type CreateGuestAuthorBody = z.infer<typeof createGuestAuthorBody>;
export type UpdateGuestAuthorBody = z.infer<typeof updateGuestAuthorBody>;
export type LinkGuestAuthorBody = z.infer<typeof linkGuestAuthorBody>;
