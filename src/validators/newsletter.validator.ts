import { z } from 'zod';
import { PAGINATION } from '../config/constants.js';

/**
 * The newsletter's request bodies (ADR-067).
 *
 * The subscribe body follows the other public forms field for field (consent
 * as a literal, the Turnstile token, the unconstrained honeypot), so the same
 * reasoning in `submission.validator.ts` applies here.
 */

const email = z.string().trim().toLowerCase().email().max(254);

export const newsletterSubscribeBody = z
  .object({
    email,
    consent: z.literal(true),
    consentTextVersion: z.string().trim().min(1).max(40),
    turnstileToken: z.string().trim().min(1).max(2048),
    website: z.string().optional(),
    // Where they signed up, e.g. "Home · footer" (N1, ADR-142).
    signedUpOn: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const newsletterUnsubscribeBody = z.object({ email }).strict();

export const listNewsletterSubscribersQuery = z
  .object({
    q: z.string().trim().min(1).max(254).optional(),
    // N1's tabs (ADR-142). Omit for everyone.
    filter: z.enum(['subscribed', 'unsubscribed', 'joined_this_month']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(PAGINATION.maxPageSize).default(20),
  })
  .strict();

/** N1's "Who" (ADR-142). */
export const exportNewsletterSubscribersQuery = z
  .object({ who: z.enum(['subscribed', 'since_last_export', 'everyone']).default('subscribed') })
  .strict();

/** N2's request note, kept in the privacy log (ADR-142). */
export const removeNewsletterSubscriberBody = z.preprocess(
  // A DELETE may come with no body at all.
  (value) => value ?? {},
  z.object({ note: z.string().trim().min(1).max(1000).optional() }).strict()
);

export type ExportNewsletterSubscribersQuery = z.infer<typeof exportNewsletterSubscribersQuery>;
export type RemoveNewsletterSubscriberBody = z.infer<typeof removeNewsletterSubscriberBody>;
export type NewsletterSubscribeBody = z.infer<typeof newsletterSubscribeBody>;
export type ListNewsletterSubscribersQuery = z.infer<typeof listNewsletterSubscribersQuery>;
