import type { IConsent } from './enquiry.interface.js';
import type { SUBSCRIBER_STATUSES } from '../constants/enums.js';

/**
 * One address on the newsletter list (ADR-067, ADR-142). Personal data.
 *
 * Unsubscribing keeps the record as `unsubscribed` (N1's tab); removing it
 * from the admin deletes it and keeps only a fingerprint in the privacy log.
 */
export interface INewsletterSubscriber {
  email: string;
  status: (typeof SUBSCRIBER_STATUSES)[number];
  unsubscribedAt?: Date | null;
  /** Where they signed up, e.g. "Home · footer" (N1's "Signed up on"). */
  signedUpOn?: string | null;
  /** The consent given on the most recent subscribe. */
  consent: IConsent;
  ipHash: string;
  userAgent?: string | null;
  createdAt: Date;
  updatedAt: Date;
}
