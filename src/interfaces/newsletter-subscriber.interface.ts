import type { IConsent } from './enquiry.interface.js';
import type { SUBSCRIBER_STATUSES } from '../constants/enums.js';

/**
 * One address on the newsletter list (ADR-067, ADR-142). Personal data.
 *
 * Unsubscribing keeps only `emailHash`, the address's one-way fingerprint,
 * with `status: unsubscribed` and the date, so N1 can count them (ADR-159).
 * Removing an address from the admin deletes it and keeps only a fingerprint
 * in the privacy log.
 */
export interface INewsletterSubscriber {
  /** Set while subscribed; never kept once they leave. */
  email?: string;
  /** Set once they leave, in place of the address (ADR-159). */
  emailHash?: string;
  status: (typeof SUBSCRIBER_STATUSES)[number];
  unsubscribedAt?: Date | null;
  /** Where they signed up, e.g. "Home · footer" (N1's "Signed up on"). */
  signedUpOn?: string | null;
  /** The consent given on the most recent subscribe; set while subscribed. */
  consent?: IConsent;
  ipHash?: string;
  userAgent?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A subscribed record, which always has its address and consent (ADR-159). */
export type ISubscribedRecord = INewsletterSubscriber & { email: string; consent: IConsent };
