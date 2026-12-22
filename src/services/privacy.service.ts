import type { FilterQuery, Types } from 'mongoose';
import { config } from '../config/env.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { fingerprintEmail } from '../helpers/hash.helper.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import {
  Booking,
  Enquiry,
  Message,
  NewsletterSubscriber,
  PrivacyRequest,
  PrivacySettings,
  User,
} from '../models/index.js';
import { record } from './audit.service.js';
import type {
  FoundData,
  FoundBooking,
  FoundEnquiry,
  FoundMessage,
  FoundSubscriber,
  IPrivacyRecordCounts,
  PrivacyOverviewSource,
  PrivacyRequestDoc,
  PrivacyRequestKind,
} from '../interfaces/privacy-request.interface.js';
import type {
  ListPrivacyRequestsQuery,
  PrivacyRetentionBody,
} from '../validators/privacy.validator.js';

/**
 * Site settings' Privacy and data (T5, ADR-144): retention, the consent log,
 * and finding, exporting or erasing one person's data under the NDPA.
 *
 * The query is an email address or a phone number, so it is never logged or
 * audited; only the counts are.
 */

export interface ActorContext {
  readonly actorId: Types.ObjectId;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CONSENT_LOG_DAYS = 30;

export async function getRetention(): Promise<PrivacyRetentionBody> {
  const stored = await PrivacySettings.findOne({ key: 'privacy' })
    .select('bookingsNotEngagedDays messagesDays')
    .lean<PrivacyRetentionBody | null>();
  return {
    bookingsNotEngagedDays: stored?.bookingsNotEngagedDays ?? config.RETENTION_ENQUIRY_DAYS,
    messagesDays: stored?.messagesDays ?? config.RETENTION_ENQUIRY_DAYS,
  };
}

export async function getPrivacyOverview(now: Date = new Date()): Promise<PrivacyOverviewSource> {
  const since = new Date(now.getTime() - CONSENT_LOG_DAYS * DAY_MS);
  const [retention, bookings, subscribers] = await Promise.all([
    getRetention(),
    Booking.countDocuments({ 'consent.at': { $gte: since } }),
    NewsletterSubscriber.countDocuments({ 'consent.at': { $gte: since } }),
  ]);
  return { retention, consentLog: { days: CONSENT_LOG_DAYS, bookings, subscribers } };
}

export async function updateRetention(
  body: PrivacyRetentionBody,
  context: ActorContext
): Promise<PrivacyOverviewSource> {
  await PrivacySettings.updateOne(
    { key: 'privacy' },
    { $set: { ...body, key: 'privacy' } },
    { upsert: true, runValidators: true }
  );
  await record({
    action: 'privacy.retention',
    entity: 'privacy',
    actor: context.actorId,
    meta: { ...body },
  });
  return getPrivacyOverview();
}

/**
 * The daily job: delete messages, and bookings that were never engaged, older
 * than T5's periods. Engaged bookings are kept: they became client work.
 */
export async function applyRetention(
  now: Date = new Date()
): Promise<{ messages: number; bookings: number }> {
  const retention = await getRetention();
  const [messages, bookings] = await Promise.all([
    Message.deleteMany({
      createdAt: { $lt: new Date(now.getTime() - retention.messagesDays * DAY_MS) },
    }),
    Booking.deleteMany({
      status: { $ne: 'engaged' },
      createdAt: { $lt: new Date(now.getTime() - retention.bookingsNotEngagedDays * DAY_MS) },
    }),
  ]);
  return { messages: messages.deletedCount, bookings: bookings.deletedCount };
}

// --- Finding one person ------------------------------------------------------

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Who the query names. An email matches exactly (stored lowercased); a phone
 * matches on its last 10 digits whatever the spacing or prefix, so
 * "+234 803 000 0201" finds "08030000201".
 */
function personFilter(query: string): {
  withPhone: FilterQuery<unknown>;
  emailOnly: FilterQuery<unknown> | null;
} {
  if (query.includes('@')) {
    const email = query.trim().toLowerCase();
    // A subscriber who left is known by the fingerprint of their address (ADR-159).
    const emailHash = fingerprintEmail(email, config.IP_HASH_SALT);
    return { withPhone: { email }, emailOnly: { $or: [{ email }, { emailHash }] } };
  }
  const digits = query.replace(/\D/g, '').slice(-10);
  const pattern = new RegExp(`${digits.split('').map(escapeRegex).join('\\D*')}\\D*$`);
  return { withPhone: { phone: pattern }, emailOnly: null };
}

const countsOf = (found: FoundData): IPrivacyRecordCounts => ({
  bookings: found.bookings.length,
  messages: found.messages.length,
  enquiries: found.enquiries.length,
  subscribers: found.subscribers.length,
});

async function find(query: string): Promise<FoundData> {
  const { withPhone, emailOnly } = personFilter(query);
  const [bookings, messages, enquiries, subscribers] = await Promise.all([
    Booking.find(withPhone)
      .select('reference startsAt consent lawyer')
      .populate({
        path: 'lawyer',
        select: 'person',
        populate: { path: 'person', select: 'honorific firstName lastName' },
      })
      .sort({ startsAt: -1 })
      .lean<FoundBooking[]>(),
    Message.find(withPhone).select('reference subject createdAt').lean<FoundMessage[]>(),
    Enquiry.find(withPhone).select('reference createdAt').lean<FoundEnquiry[]>(),
    // Subscribers hold an email address only.
    emailOnly === null
      ? Promise.resolve([])
      : NewsletterSubscriber.find(emailOnly)
          .select('status consent createdAt')
          .lean<FoundSubscriber[]>(),
  ]);
  return { bookings, messages, enquiries, subscribers };
}

export async function findPersonalData(query: string, context: ActorContext): Promise<FoundData> {
  const found = await find(query);
  await record({
    action: 'privacy.search',
    entity: 'privacy',
    actor: context.actorId,
    meta: { ...countsOf(found) },
  });
  return found;
}

async function actorName(context: ActorContext): Promise<string | null> {
  const user = await User.findById(context.actorId).select('name').lean<{ name: string } | null>();
  return user?.name ?? null;
}

async function logRequest(
  kind: PrivacyRequestKind,
  records: IPrivacyRecordCounts,
  context: ActorContext
): Promise<PrivacyRequestDoc> {
  const created = await PrivacyRequest.create({
    kind,
    records,
    by: context.actorId,
    byName: await actorName(context),
  });
  await record({
    action: `privacy.${kind}`,
    entity: 'privacy',
    entityId: created._id,
    actor: context.actorId,
    meta: { ...records },
  });
  return created.toObject();
}

/** Fields of ours, not the person's: left out of the copy they are sent. */
const NOT_THEIRS = '-ipHash -userAgent -emailHash -__v';

/** The records as plain JSON (ids and dates as strings), per place. */
export interface PersonalDataExport {
  readonly bookings: unknown[];
  readonly messages: unknown[];
  readonly enquiries: unknown[];
  readonly subscribers: unknown[];
}

/** T5's "Export a copy": everything stored about them, logged as a request. */
export async function exportPersonalData(
  query: string,
  context: ActorContext
): Promise<PersonalDataExport> {
  const { withPhone, emailOnly } = personFilter(query);
  const [bookings, messages, enquiries, subscribers] = await Promise.all([
    Booking.find(withPhone).select(NOT_THEIRS).lean(),
    Message.find(withPhone).select(NOT_THEIRS).lean(),
    Enquiry.find(withPhone).select(NOT_THEIRS).lean(),
    emailOnly === null
      ? Promise.resolve([])
      : NewsletterSubscriber.find(emailOnly).select(NOT_THEIRS).lean(),
  ]);

  await logRequest(
    'export',
    {
      bookings: bookings.length,
      messages: messages.length,
      enquiries: enquiries.length,
      subscribers: subscribers.length,
    },
    context
  );

  const plain = (rows: readonly unknown[]): unknown[] => rows.map(toPlainJson);
  return {
    bookings: plain(bookings),
    messages: plain(messages),
    enquiries: plain(enquiries),
    subscribers: plain(subscribers),
  };
}

/** How an erased booking stays in the calendar (T5-4). */
const ERASED_BOOKING = {
  fullName: 'Erased client',
  organization: null,
  email: 'erased@erased.invalid',
  phone: null,
  summary: 'Erased at the client’s request.',
  ipHash: '0'.repeat(64),
  userAgent: null,
  conflictNote: null,
  matter: null,
  notes: [],
};

/**
 * T5's "Erase everything": messages, enquiries and subscriber records go; a
 * booking keeps its time and lawyer as "Erased client". The log keeps the
 * counts and who did it, with no personal data and no fingerprint.
 */
export async function erasePersonalData(
  query: string,
  context: ActorContext
): Promise<PrivacyRequestDoc> {
  const found = await find(query);
  const ids = (rows: readonly { _id: Types.ObjectId }[]): Types.ObjectId[] =>
    rows.map((row) => row._id);

  await Promise.all([
    Booking.updateMany({ _id: { $in: ids(found.bookings) } }, { $set: ERASED_BOOKING }),
    Message.deleteMany({ _id: { $in: ids(found.messages) } }),
    Enquiry.deleteMany({ _id: { $in: ids(found.enquiries) } }),
    NewsletterSubscriber.deleteMany({ _id: { $in: ids(found.subscribers) } }),
  ]);

  return logRequest('erasure', countsOf(found), context);
}

export async function listPrivacyRequests(
  query: ListPrivacyRequestsQuery
): Promise<{ items: PrivacyRequestDoc[]; total: number }> {
  const [items, total] = await Promise.all([
    PrivacyRequest.find()
      .select('-emailHash')
      .sort({ createdAt: -1, _id: -1 })
      .skip(toSkip(query.page, query.pageSize))
      .limit(query.pageSize)
      .lean<PrivacyRequestDoc[]>(),
    PrivacyRequest.countDocuments(),
  ]);
  return { items, total };
}
