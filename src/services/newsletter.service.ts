import type { FilterQuery, Types } from 'mongoose';
import { config } from '../config/env.js';
import { NotFoundError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { fingerprintEmail, hashIp } from '../helpers/hash.helper.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { startOfLagosMonth } from '../helpers/lagos-month.helper.js';
import { AuditLog, NewsletterSubscriber, PrivacyRequest, User } from '../models/index.js';
import { record, recordOrThrow } from './audit.service.js';
import { isBot, requireHuman, USER_AGENT_MAX } from './submission.service.js';
import type { RequestContext } from './submission.service.js';
import type {
  INewsletterSubscriber,
  ISubscribedRecord,
} from '../interfaces/newsletter-subscriber.interface.js';
import type {
  ExportNewsletterSubscribersQuery,
  ListNewsletterSubscribersQuery,
  NewsletterSubscribeBody,
  RemoveNewsletterSubscriberBody,
} from '../validators/newsletter.validator.js';

/**
 * The newsletter mailing list (ADR-067).
 *
 * Deliberately simple: submitting an address puts it on the list, and asking
 * to leave keeps only a fingerprint of it (ADR-159). Nothing is emailed. Both answers are the same for
 * every address, so neither endpoint says who is subscribed.
 *
 * Personal data throughout: nothing here logs an address, and the audit
 * entries record counts and ids, never who.
 */

export type LeanSubscriber = ISubscribedRecord & { _id: Types.ObjectId };

const fingerprintOf = (email: string): string => fingerprintEmail(email, config.IP_HASH_SALT);

/** Whether the firm removed this address before (N2): it is never added back. */
async function isRemoved(email: string): Promise<boolean> {
  return (await PrivacyRequest.exists({ emailHash: fingerprintOf(email) })) !== null;
}

export async function subscribe(
  body: NewsletterSubscribeBody,
  context: RequestContext
): Promise<void> {
  if (isBot(body.website)) {
    logger.info({ form: 'newsletter', outcome: 'honeypot' }, 'submission discarded');
    return;
  }

  await requireHuman(body.turnstileToken, context.ip);

  // The same answer as a new address, so the form says nothing about who was removed.
  if (await isRemoved(body.email)) {
    logger.info({ form: 'newsletter', outcome: 'removed_before' }, 'submission discarded');
    return;
  }

  // Coming back is their own choice: the fingerprint left when they
  // unsubscribed goes, and they join afresh (ADR-159).
  await NewsletterSubscriber.deleteOne({
    emailHash: fingerprintOf(body.email),
    status: 'unsubscribed',
  });

  // An upsert, so subscribing twice is not an error. A repeat refreshes the
  // consent record, which then shows the wording agreed to most recently.
  await NewsletterSubscriber.updateOne(
    { email: body.email },
    {
      $set: {
        status: 'subscribed',
        unsubscribedAt: null,
        consent: { given: true, textVersion: body.consentTextVersion, at: new Date() },
        ipHash: hashIp(context.ip, config.IP_HASH_SALT),
        userAgent: context.userAgent?.slice(0, USER_AGENT_MAX) ?? null,
      },
      $setOnInsert: { email: body.email, signedUpOn: body.signedUpOn ?? null },
    },
    { upsert: true, runValidators: true }
  );

  logger.info({ form: 'newsletter', outcome: 'subscribed' }, 'submission received');
}

/**
 * The address goes; a one-way fingerprint and the date stay, so N1 can count
 * who left (ADR-159). Nothing kept can be read back as an address.
 */
export async function unsubscribe(email: string): Promise<void> {
  const result = await NewsletterSubscriber.updateOne(
    { email, status: 'subscribed' },
    {
      $set: { status: 'unsubscribed', unsubscribedAt: new Date(), emailHash: fingerprintOf(email) },
      $unset: { email: 1, consent: 1, ipHash: 1, userAgent: 1, signedUpOn: 1 },
    }
  );

  logger.info(
    { form: 'newsletter', outcome: result.modifiedCount === 1 ? 'unsubscribed' : 'not_listed' },
    'unsubscribe requested'
  );
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface ActorContext {
  readonly actorId: Types.ObjectId;
}

export interface SubscriberCounts {
  readonly subscribed: number;
  readonly unsubscribed: number;
  readonly joinedThisMonth: number;
  readonly joinedSinceLastExport: number;
  readonly lastExportAt: Date | null;
}

/** When the list was last downloaded: N1's "since the last send". */
async function lastExportAt(): Promise<Date | null> {
  const entry = await AuditLog.findOne({ action: 'newsletter.export' })
    .sort({ at: -1 })
    .select('at')
    .lean<{ at: Date } | null>();
  return entry?.at ?? null;
}

const joinedSince = (since: Date | null): FilterQuery<INewsletterSubscriber> => ({
  status: 'subscribed',
  ...(since === null ? {} : { createdAt: { $gt: since } }),
});

/** N1's badges and N1-2's "Who" counts. */
export async function subscriberCounts(now: Date = new Date()): Promise<SubscriberCounts> {
  const since = await lastExportAt();
  const [subscribed, unsubscribed, joinedThisMonth, joinedSinceLastExport] = await Promise.all([
    NewsletterSubscriber.countDocuments({ status: 'subscribed' }),
    NewsletterSubscriber.countDocuments({ status: 'unsubscribed' }),
    NewsletterSubscriber.countDocuments({
      status: 'subscribed',
      createdAt: { $gte: startOfLagosMonth(now) },
    }),
    NewsletterSubscriber.countDocuments(joinedSince(since)),
  ]);
  return { subscribed, unsubscribed, joinedThisMonth, joinedSinceLastExport, lastExportAt: since };
}

export async function listSubscribers(
  options: ListNewsletterSubscribersQuery,
  context: ActorContext
): Promise<{ items: LeanSubscriber[]; total: number; counts: SubscriberCounts }> {
  // Only subscribed people are listed; those who left are a count (ADR-159).
  const filter: FilterQuery<INewsletterSubscriber> = { status: 'subscribed' };
  if (options.q !== undefined) filter.email = new RegExp(escapeRegex(options.q), 'i');
  if (options.filter === 'joined_this_month') {
    filter.createdAt = { $gte: startOfLagosMonth(new Date()) };
  }

  const [items, total, counts] = await Promise.all([
    NewsletterSubscriber.find(filter)
      .select('email status signedUpOn unsubscribedAt consent createdAt')
      .sort({ createdAt: -1, _id: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<LeanSubscriber[]>(),
    NewsletterSubscriber.countDocuments(filter),
    subscriberCounts(),
  ]);

  // As with submissions: the rows are personal data, so reading them is
  // recorded. The search is recorded as used or not, never its text, which
  // is part of somebody's address.
  await record({
    action: 'newsletter.list',
    entity: 'newsletter',
    actor: context.actorId,
    meta: {
      page: options.page,
      pageSize: options.pageSize,
      filter: options.filter ?? 'all',
      searched: options.q !== undefined,
      returned: items.length,
    },
  });

  return { items, total, counts };
}

/**
 * The list to import into the email platform (N1-2): everyone subscribed, or
 * those joined since the last export.
 *
 * The one read here that must be audited or not happen: it hands over every
 * address at once, outside anything this API can see afterwards. That entry
 * is also what "since the last export" counts from.
 */
export async function exportSubscribers(
  query: ExportNewsletterSubscribersQuery,
  context: ActorContext
): Promise<LeanSubscriber[]> {
  const filter: FilterQuery<INewsletterSubscriber> =
    query.who === 'subscribed' ? { status: 'subscribed' } : joinedSince(await lastExportAt());

  const subscribers = await NewsletterSubscriber.find(filter)
    .select('email status signedUpOn createdAt')
    .sort({ createdAt: 1, _id: 1 })
    .lean<LeanSubscriber[]>();

  await recordOrThrow({
    action: 'newsletter.export',
    entity: 'newsletter',
    actor: context.actorId,
    meta: { who: query.who, rows: subscribers.length },
  });

  return subscribers;
}

/**
 * Removal (N2, NDPA erasure): the record goes, a one-way fingerprint is kept
 * in the privacy log so the address is never added back, and the request is
 * logged with the firm's note. Nothing kept names the person.
 */
export async function deleteSubscriber(
  id: string,
  body: RemoveNewsletterSubscriberBody,
  context: ActorContext
): Promise<void> {
  const deleted = await NewsletterSubscriber.findOneAndDelete({ _id: id, status: 'subscribed' })
    .select('_id email')
    .lean<{ _id: Types.ObjectId; email: string } | null>();

  if (!deleted) throw new NotFoundError('Subscriber');

  const user = await User.findById(context.actorId).select('name').lean<{ name: string } | null>();

  await PrivacyRequest.create({
    kind: 'subscriber_removal',
    note: body.note ?? null,
    records: { bookings: 0, messages: 0, enquiries: 0, subscribers: 1 },
    emailHash: fingerprintOf(deleted.email),
    by: context.actorId,
    byName: user?.name ?? null,
  });

  await record({
    action: 'newsletter.delete',
    entity: 'newsletter',
    entityId: deleted._id,
    actor: context.actorId,
  });
}

/**
 * ADR-159's one-off migration: every unsubscribed record that still holds an
 * address keeps only its fingerprint. Idempotent: a converted record has no
 * address and is not matched again.
 */
export async function migrateUnsubscribed(): Promise<{ converted: number }> {
  const legacy = await NewsletterSubscriber.find({
    status: 'unsubscribed',
    email: { $type: 'string' },
  })
    .select('_id email')
    .lean<{ _id: Types.ObjectId; email: string }[]>();

  for (const record of legacy) {
    const emailHash = fingerprintOf(record.email);
    // Two records for one person cannot both keep the fingerprint.
    await NewsletterSubscriber.deleteMany({ emailHash, _id: { $ne: record._id } });
    await NewsletterSubscriber.updateOne(
      { _id: record._id },
      {
        $set: { emailHash },
        $unset: { email: 1, consent: 1, ipHash: 1, userAgent: 1, signedUpOn: 1 },
      }
    );
  }

  return { converted: legacy.length };
}
