import { z } from 'zod';
import { objectId, objectIdRef } from './common.validator.js';

/** Guest authors (ADR-087): a byline, an organisation and an optional photo. */

const name = z.string().trim().min(1).max(120);
const organisation = z.string().trim().max(160).nullable();

export const createGuestAuthorBody = z
  .object({ name, organisation: organisation.optional(), photo: objectIdRef.optional() })
  .strict();

/** Links the guest to `person`; their posts keep the byline (ADR-154). */
export const linkGuestAuthorBody = z.object({ person: objectId }).strict();

export type CreateGuestAuthorBody = z.infer<typeof createGuestAuthorBody>;
export type LinkGuestAuthorBody = z.infer<typeof linkGuestAuthorBody>;
