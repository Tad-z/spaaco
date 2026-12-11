import type { Types } from 'mongoose';
import type { NewsletterSubscriberAdmin, NewsletterSubscriberListMeta } from '../types/api.js';
import type { INewsletterSubscriber } from '../interfaces/newsletter-subscriber.interface.js';
import { toCsv } from '../helpers/csv.helper.js';

/**
 * The mailing list as the dashboard shows it (ADR-067, ADR-142).
 *
 * `ipHash` and the user agent stay behind for abuse investigation, as with
 * every submission. Its creation time is when the address joined.
 */

type SubscriberDoc = Pick<
  INewsletterSubscriber,
  'email' | 'status' | 'signedUpOn' | 'unsubscribedAt' | 'consent' | 'createdAt'
> & {
  _id: Types.ObjectId;
};

export function toNewsletterSubscriberAdmin(doc: SubscriberDoc): NewsletterSubscriberAdmin {
  return {
    id: doc._id.toString(),
    email: doc.email,
    status: doc.status,
    signedUpOn: doc.signedUpOn ?? null,
    consent: {
      given: true,
      textVersion: doc.consent.textVersion,
      at: doc.consent.at.toISOString(),
    },
    subscribedAt: doc.createdAt.toISOString(),
    unsubscribedAt: doc.unsubscribedAt?.toISOString() ?? null,
  };
}

export interface SubscriberCountsSource {
  readonly subscribed: number;
  readonly unsubscribed: number;
  readonly joinedThisMonth: number;
  readonly joinedSinceLastExport: number;
  readonly lastExportAt: Date | null;
}

export function toSubscriberListMeta(
  page: { page: number; pageSize: number; total: number; totalPages: number },
  counts: SubscriberCountsSource
): NewsletterSubscriberListMeta {
  return {
    ...page,
    counts: {
      subscribed: counts.subscribed,
      unsubscribed: counts.unsubscribed,
      joinedThisMonth: counts.joinedThisMonth,
      joinedSinceLastExport: counts.joinedSinceLastExport,
    },
    lastExportAt: counts.lastExportAt?.toISOString() ?? null,
  };
}

/** N1-2's columns: email, joined, signed up on, plus the status for "Everyone". */
export function toNewsletterCsv(
  rows: readonly Pick<INewsletterSubscriber, 'email' | 'status' | 'signedUpOn' | 'createdAt'>[],
  withStatus: boolean
): string {
  return toCsv(
    ['email', 'joined', 'signedUpOn', ...(withStatus ? ['status'] : [])],
    rows.map((row) => [
      row.email,
      row.createdAt.toISOString(),
      row.signedUpOn ?? '',
      ...(withStatus ? [row.status] : []),
    ])
  );
}
