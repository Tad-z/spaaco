import type { FilterQuery, Types } from 'mongoose';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { Booking, BookingLawyer, Person, User } from '../models/index.js';
import { generateReference } from '../helpers/reference.helper.js';
import { canMoveTo, holdsSlot } from '../helpers/booking-status.helper.js';
import { addDays, lagosDate, lagosInstant, shortLagos } from '../helpers/booking-slots.helper.js';
import type { Interval } from '../helpers/booking-slots.helper.js';
import { BOOKINGS } from '../config/constants.js';
import { BOOKING_STATUSES } from '../constants/enums.js';
import { record, recordOrThrow } from './audit.service.js';
import { notify } from './notification.service.js';
import {
  createWithReference,
  envelope,
  isBot,
  isDuplicateKey,
  requireHuman,
} from './submission.service.js';
import type { RequestContext } from './submission.service.js';
import { findPublicLawyer, isLawyerFree, slotsFor } from './booking-slot.service.js';
import {
  getBookingLawyer,
  getBookingSettings,
  listBookingLawyers,
} from './booking-setup.service.js';
import {
  lawyerDisplayName,
  sendClientMessage,
  sendClientTemplate,
  sendLawyerNew,
  sendLawyerNotice,
} from './booking-mail.service.js';
import type { IBookingDoc, IBookingLawyerDoc } from '../interfaces/booking.interface.js';
import type { BookingStatus, TimeOffType } from '../types/api.js';
import type {
  AdminSlotsQuery,
  BookingBody,
  CalendarQuery,
  ExportBookingsQuery,
  ListBookingsQuery,
  NoteBody,
  ReassignBody,
  RescheduleBody,
  StatusChangeBody,
} from '../validators/booking.validator.js';

/**
 * Bookings: Discuss a Mandate with a lawyer and a time (ADR-112).
 *
 * The public half reuses the enquiry's steps in the same order (honeypot,
 * captcha, then store, then mail), adding the slot check. Two clients racing
 * for one slot are settled by a unique index, not by the check alone.
 *
 * The admin half moves a booking through its pipeline. Every read of a
 * booking is audit-logged, as for enquiries, because it names a client.
 */

export interface ActorContext {
  readonly actorId?: Types.ObjectId;
}

const PERSON_FIELDS = 'slug honorific firstName lastName postNominals role jobTitle email';

const POPULATE = [
  {
    path: 'lawyer',
    select: 'person office meetingModes weeklyHours bookable timeOff',
    populate: [
      { path: 'person', select: PERSON_FIELDS },
      { path: 'office', select: 'slug name address' },
    ],
  },
  { path: 'office', select: 'slug name address' },
];

async function loadBooking(id: string | Types.ObjectId): Promise<IBookingDoc> {
  const booking = await Booking.findById(id).populate(POPULATE).lean<IBookingDoc | null>();
  if (!booking) throw new NotFoundError('Booking');
  return booking;
}

const TAKEN = 'That time has just been taken. Please pick another.';

/** The slot index refusing a second booking, as opposed to a reference collision. */
function isSlotClash(error: unknown): boolean {
  if (!isDuplicateKey(error)) return false;
  const pattern = (error as { keyPattern?: unknown }).keyPattern;
  return typeof pattern === 'object' && pattern !== null && 'lawyer' in pattern;
}

export interface BookingReceipt {
  readonly reference: string;
  readonly confirmationMessage: string;
}

export async function submitBooking(
  body: BookingBody,
  context: RequestContext
): Promise<BookingReceipt> {
  const settings = await getBookingSettings();

  if (isBot(body.website)) {
    const reference = generateReference('BKG');
    logger.info({ reference, outcome: 'honeypot' }, 'submission discarded');
    return { reference, confirmationMessage: settings.confirmationMessage };
  }

  await requireHuman(body.turnstileToken, context.ip);

  const lawyer = await findPublicLawyer(body.lawyer);
  if (!lawyer) {
    throw new ValidationError('That lawyer cannot be booked', [
      { path: 'lawyer', message: 'not bookable' },
    ]);
  }
  const full = await getBookingLawyer(lawyer._id);
  if (!full.meetingModes.includes(body.mode)) {
    throw new ValidationError('That lawyer does not meet clients this way', [
      { path: 'mode', message: 'not offered' },
    ]);
  }

  const startsAt = new Date(body.startsAt);
  if (!(await isLawyerFree(lawyer, startsAt))) throw new ConflictError(TAKEN);

  const now = new Date();

  let created;
  try {
    created = await createWithReference('BKG', (reference) =>
      Booking.create({
        ...envelope(reference, body, context),
        fullName: body.fullName,
        organization: body.organization ?? null,
        email: body.email,
        phone: body.phone ?? null,
        summary: body.summary,
        lawyer: lawyer._id,
        office: full.office?._id ?? null,
        startsAt,
        endsAt: new Date(startsAt.getTime() + settings.meetingMinutes * 60_000),
        durationMinutes: settings.meetingMinutes,
        mode: body.mode,
        history: [
          {
            at: now,
            action: 'booked',
            text: `Booked through Discuss a Mandate${body.sourcePath ? ` on ${body.sourcePath}` : ''}`,
          },
          { at: now, action: 'emailed', text: `Emailed to ${lawyerDisplayName(full)}` },
        ],
      })
    );
  } catch (error: unknown) {
    if (isSlotClash(error)) throw new ConflictError(TAKEN);
    throw error;
  }

  logger.info({ reference: created.reference, form: 'booking' }, 'submission received');

  const booking = await loadBooking(created._id);
  await notify('new_booking', {
    reference: created.reference,
    bookingId: created._id,
    officeId: booking.office?._id ?? null,
  });
  await sendLawyerNew(booking);
  await sendClientTemplate(booking, 'received');

  return { reference: created.reference, confirmationMessage: settings.confirmationMessage };
}

// --- The inbox --------------------------------------------------------------

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The inbox's filters; the calendar adds its date range. */
async function filterFor(
  query: ExportBookingsQuery & { from?: string; to?: string }
): Promise<FilterQuery<unknown>> {
  const filter: Record<string, unknown> = {};
  if (query.status !== undefined) filter.status = query.status;
  if (query.lawyer !== undefined) filter.lawyer = query.lawyer;
  if (query.office !== undefined) filter.office = query.office;
  if (query.from !== undefined || query.to !== undefined) {
    filter.startsAt = {
      ...(query.from === undefined ? {} : { $gte: lagosInstant(query.from, '00:00') }),
      ...(query.to === undefined ? {} : { $lt: lagosInstant(addDays(query.to, 1), '00:00') }),
    };
  }
  if (query.q !== undefined) {
    const words = new RegExp(escapeRegex(query.q), 'i');
    const people = await Person.find({ $or: [{ firstName: words }, { lastName: words }] })
      .select('_id')
      .lean<{ _id: Types.ObjectId }[]>();
    const lawyers = await BookingLawyer.find({ person: { $in: people.map((p) => p._id) } })
      .select('_id')
      .lean<{ _id: Types.ObjectId }[]>();
    filter.$or = [
      { fullName: words },
      { organization: words },
      { summary: words },
      { lawyer: { $in: lawyers.map((lawyer) => lawyer._id) } },
    ];
  }
  return filter;
}

export async function listBookings(
  query: ListBookingsQuery,
  context: ActorContext = {}
): Promise<{ items: IBookingDoc[]; total: number; newCount: number }> {
  const filter = await filterFor(query);
  const [items, total, newCount] = await Promise.all([
    Booking.find(filter)
      .populate(POPULATE)
      .sort({ startsAt: -1, _id: -1 })
      .skip((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .lean<IBookingDoc[]>(),
    Booking.countDocuments(filter),
    Booking.countDocuments({ status: 'new' }),
  ]);

  // Rows name clients, so the list is audited like a detail read: the page and
  // filter, never the contents.
  await record({
    action: 'booking.list',
    entity: 'booking',
    actor: context.actorId ?? null,
    meta: { page: query.page, status: query.status ?? 'any', returned: items.length },
  });

  return { items, total, newCount };
}

/** The calendar: bookings in a range, with the lawyers' time off in it. */
export async function bookingCalendar(
  query: CalendarQuery,
  context: ActorContext = {}
): Promise<{
  items: IBookingDoc[];
  timeOff: { lawyer: IBookingLawyerDoc; from: string; to: string; type: TimeOffType }[];
}> {
  const filter = await filterFor(query);
  const lawyerFilter: Record<string, unknown> = {};
  if (query.lawyer !== undefined) lawyerFilter._id = query.lawyer;
  if (query.office !== undefined) lawyerFilter.office = query.office;

  const [items, lawyers] = await Promise.all([
    Booking.find(filter).populate(POPULATE).sort({ startsAt: 1 }).limit(1000).lean<IBookingDoc[]>(),
    listBookingLawyers(lawyerFilter),
  ]);

  await record({
    action: 'booking.calendar',
    entity: 'booking',
    actor: context.actorId ?? null,
    meta: { from: query.from, to: query.to, returned: items.length },
  });

  return {
    items,
    timeOff: lawyers.flatMap((lawyer) =>
      lawyer.timeOff
        .filter((entry) => entry.from <= query.to && entry.to >= query.from)
        .map((entry) => ({ lawyer, from: entry.from, to: entry.to, type: entry.type }))
    ),
  };
}

/** What the export holds: the list's columns (B3), nothing more. */
export async function exportBookings(
  query: ExportBookingsQuery,
  context: ActorContext = {}
): Promise<string[][]> {
  const items = await Booking.find(await filterFor(query))
    .populate(POPULATE)
    .sort({ startsAt: -1 })
    .limit(BOOKINGS.maxExportRows)
    .lean<IBookingDoc[]>();

  // Refused if it cannot be recorded, as for the mailing list export.
  await recordOrThrow({
    action: 'booking.export',
    entity: 'booking',
    actor: context.actorId ?? null,
    meta: { rows: items.length, status: query.status ?? 'any' },
  });

  return items.map((booking) => [
    booking.fullName,
    booking.organization ?? '',
    lawyerDisplayName(booking.lawyer),
    shortLagos(booking.startsAt),
    booking.office?.name ?? '',
    BOOKING_STATUSES.labels[booking.status],
  ]);
}

export const EXPORT_HEADER = [
  'client',
  'company',
  'lawyer',
  'when (Lagos)',
  'office',
  'status',
] as const;

export async function getBooking(id: string, context: ActorContext = {}): Promise<IBookingDoc> {
  const booking = await loadBooking(id);
  await record({
    action: 'booking.view',
    entity: 'booking',
    entityId: booking._id,
    actor: context.actorId ?? null,
    meta: { reference: booking.reference },
  });
  return booking;
}

// --- Handling a booking -----------------------------------------------------

async function actorName(context: ActorContext): Promise<string | null> {
  if (context.actorId === undefined) return null;
  const user = await User.findById(context.actorId).select('name').lean<{ name: string } | null>();
  return user?.name ?? null;
}

const by = (name: string | null): string => (name === null ? '' : ` by ${name}`);

async function audit(
  action: string,
  booking: { _id: Types.ObjectId; reference: string },
  context: ActorContext,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await record({
    action: `booking.${action}`,
    entity: 'booking',
    entityId: booking._id,
    actor: context.actorId ?? null,
    meta: { reference: booking.reference, ...meta },
  });
}

/** Saves a change, turning the slot index's refusal into a 409. */
async function save(id: Types.ObjectId, update: Record<string, unknown>): Promise<void> {
  try {
    await Booking.updateOne({ _id: id }, update, { runValidators: true });
  } catch (error: unknown) {
    if (isSlotClash(error)) throw new ConflictError('The lawyer already has a booking then.');
    throw error;
  }
}

const VERBS: Record<BookingStatus, string> = {
  new: 'Reopened',
  confirmed: 'Confirmed',
  on_hold: 'Flagged as a possible conflict',
  met: 'Marked as met',
  engaged: 'Engaged',
  declined: 'Declined',
  cancelled: 'Cancelled',
};

const SUBJECTS: Partial<Record<BookingStatus, string>> = {
  declined: 'About your meeting request',
  cancelled: 'Your meeting has been cancelled',
  engaged: 'Thank you, and next steps',
};

export async function changeStatus(
  id: string,
  body: StatusChangeBody,
  context: ActorContext = {}
): Promise<IBookingDoc> {
  const booking = await loadBooking(id);
  if (!canMoveTo(booking.status, body.status)) {
    throw new ConflictError(
      `A booking that is ${BOOKING_STATUSES.labels[booking.status].toLowerCase()} cannot be moved to ${BOOKING_STATUSES.labels[body.status].toLowerCase()}.`
    );
  }

  // Reopening takes the time back, so a meeting still ahead must still be
  // free. One already past needs only the slot index.
  const regains = holdsSlot(body.status) && !holdsSlot(booking.status);
  if (regains && booking.lawyer && booking.startsAt > new Date()) {
    const free = await isLawyerFree(booking.lawyer, booking.startsAt, {
      asFirm: true,
      excludeBooking: booking._id,
      meetingMinutes: booking.durationMinutes,
    });
    if (!free) throw new ConflictError('The lawyer already has a booking then.');
  }

  const name = await actorName(context);
  const emailsClient =
    body.status === 'confirmed' || (body.notifyClient && body.message !== undefined);
  const set: Record<string, unknown> = { status: body.status, holdsSlot: holdsSlot(body.status) };
  if (body.status === 'on_hold') set.conflictNote = body.note;
  if (body.remind !== undefined) set.remind = body.remind;
  if (body.matter !== undefined) {
    set.matter = {
      name: body.matter.name ?? null,
      practiceArea: body.matter.practiceArea ?? null,
      lead: body.matter.lead ?? null,
    };
  }

  const text =
    `${VERBS[body.status]}${by(name)}` +
    `${body.reason === undefined ? '' : `: ${body.reason}`}.` +
    (emailsClient ? ' Client emailed.' : '');

  await save(booking._id, {
    $set: set,
    $push: { history: { at: new Date(), action: body.status, text, byName: name } },
  });
  await audit('status', booking, context, { from: booking.status, to: body.status });

  const updated = await loadBooking(booking._id);
  if (body.status === 'confirmed') {
    await sendClientTemplate(updated, 'confirmed');
  } else if (emailsClient && body.message !== undefined) {
    await sendClientMessage(updated, SUBJECTS[body.status] ?? 'About your meeting', body.message);
  }
  if (body.status === 'on_hold') {
    await sendLawyerNotice(
      updated.lawyer,
      updated,
      `Booking ${updated.reference}: possible conflict`,
      `Booking ${updated.reference} has been flagged as a possible conflict. Please check it before it is confirmed.`
    );
  }

  return updated;
}

/** Only a booking still ahead of its meeting can move or change hands. */
const MOVABLE: readonly BookingStatus[] = ['new', 'on_hold', 'confirmed'];

export async function rescheduleBooking(
  id: string,
  body: RescheduleBody,
  context: ActorContext = {}
): Promise<IBookingDoc> {
  const booking = await loadBooking(id);
  if (!MOVABLE.includes(booking.status) || !booking.lawyer) {
    throw new ConflictError('Only a new, on-hold or confirmed booking can be moved.');
  }

  const startsAt = new Date(body.startsAt);
  const free = await isLawyerFree(booking.lawyer, startsAt, {
    asFirm: true,
    excludeBooking: booking._id,
    meetingMinutes: booking.durationMinutes,
  });
  if (!free) {
    throw new ConflictError(`${lawyerDisplayName(booking.lawyer)} is not free then.`);
  }

  const name = await actorName(context);
  const text =
    `Moved from ${shortLagos(booking.startsAt)} to ${shortLagos(startsAt)}${by(name)}.` +
    (body.notifyClient ? ' Client emailed.' : '');
  await save(booking._id, {
    $set: {
      startsAt,
      endsAt: new Date(startsAt.getTime() + booking.durationMinutes * 60_000),
      reminderSentAt: null,
    },
    $push: { history: { at: new Date(), action: 'rescheduled', text, byName: name } },
  });
  await audit('reschedule', booking, context);

  const updated = await loadBooking(booking._id);
  if (body.notifyClient) {
    await sendClientMessage(
      updated,
      `Your meeting with ${lawyerDisplayName(updated.lawyer)} has moved`,
      body.message ?? 'We have moved your meeting to a new time.',
      { withMeeting: true }
    );
  }
  return updated;
}

export async function reassignBooking(
  id: string,
  body: ReassignBody,
  context: ActorContext = {}
): Promise<IBookingDoc> {
  const booking = await loadBooking(id);
  if (!MOVABLE.includes(booking.status)) {
    throw new ConflictError('Only a new, on-hold or confirmed booking can be reassigned.');
  }
  if (booking.lawyer?._id.equals(body.lawyer)) {
    throw new ValidationError('The booking is already with that lawyer', [
      { path: 'lawyer', message: 'unchanged' },
    ]);
  }

  const next = await BookingLawyer.findOne({ _id: body.lawyer, bookable: true }).lean();
  if (!next) throw new NotFoundError('Lawyer');
  const free = await isLawyerFree(next, booking.startsAt, {
    asFirm: true,
    meetingMinutes: booking.durationMinutes,
  });
  if (!free) throw new ConflictError('That lawyer is not free then.');

  const nextDoc = await getBookingLawyer(next._id);
  const name = await actorName(context);
  const text = `Reassigned from ${lawyerDisplayName(booking.lawyer)} to ${lawyerDisplayName(nextDoc)}${by(name)}.`;
  await save(booking._id, {
    $set: { lawyer: next._id, office: nextDoc.office?._id ?? null },
    $push: { history: { at: new Date(), action: 'reassigned', text, byName: name } },
  });
  await audit('reassign', booking, context);

  const updated = await loadBooking(booking._id);
  if (body.notifyNewLawyer) await sendLawyerNew(updated);
  if (body.notifyPreviousLawyer) {
    await sendLawyerNotice(
      booking.lawyer,
      updated,
      `Booking ${updated.reference} reassigned`,
      `Booking ${updated.reference} on ${shortLagos(updated.startsAt)} has been reassigned to ${lawyerDisplayName(nextDoc)}.`
    );
  }
  if (body.notifyClient) {
    await sendClientMessage(
      updated,
      `Your meeting is now with ${lawyerDisplayName(nextDoc)}`,
      body.message ?? `Your meeting will now be with ${lawyerDisplayName(nextDoc)}.`,
      { withMeeting: true }
    );
  }
  return updated;
}

export async function addBookingNote(
  id: string,
  body: NoteBody,
  context: ActorContext = {}
): Promise<IBookingDoc> {
  const booking = await Booking.findById(id).select('reference').lean();
  if (!booking) throw new NotFoundError('Booking');

  const name = await actorName(context);
  await Booking.updateOne(
    { _id: booking._id },
    {
      $push: {
        notes: { text: body.text, by: context.actorId ?? null, byName: name, at: new Date() },
      },
    }
  );
  await audit('note', booking, context);
  return loadBooking(booking._id);
}

/** The lawyer's free times for moving this booking (B3). */
export async function bookingSlots(
  id: string,
  query: AdminSlotsQuery
): Promise<{ lawyer: string; meetingMinutes: number; slots: Interval[] }> {
  const booking = await loadBooking(id);
  if (!booking.lawyer) throw new NotFoundError('Lawyer');
  const result = await slotsFor(booking.lawyer, query, {
    asFirm: true,
    excludeBooking: booking._id,
    meetingMinutes: booking.durationMinutes,
  });
  return { lawyer: booking.lawyer._id.toHexString(), ...result };
}

/** Other bookable lawyers free at this booking's time (B4). */
export async function freeLawyersFor(id: string): Promise<IBookingLawyerDoc[]> {
  const booking = await loadBooking(id);
  const others = await listBookingLawyers({
    bookable: true,
    ...(booking.lawyer ? { _id: { $ne: booking.lawyer._id } } : {}),
  });
  const free = await Promise.all(
    others.map((lawyer) =>
      isLawyerFree(lawyer, booking.startsAt, {
        asFirm: true,
        meetingMinutes: booking.durationMinutes,
      })
    )
  );
  return others.filter((_lawyer, index) => free[index]);
}

/**
 * The day-before reminders (ADR-113): from 09:00 Lagos, every confirmed
 * booking tomorrow that wants one and has not had one. Marked first, so a
 * crash between marking and sending loses a reminder rather than repeating it.
 */
export async function sendDueReminders(now: Date = new Date()): Promise<number> {
  const settings = await getBookingSettings();
  const today = lagosDate(now);
  if (!settings.remindDayBefore || now < lagosInstant(today, BOOKINGS.reminderTime)) return 0;

  const tomorrow = addDays(today, 1);
  const due = await Booking.find({
    status: 'confirmed',
    remind: true,
    reminderSentAt: null,
    startsAt: {
      $gte: lagosInstant(tomorrow, '00:00'),
      $lt: lagosInstant(addDays(tomorrow, 1), '00:00'),
    },
  })
    .select('_id')
    .lean<{ _id: Types.ObjectId }[]>();

  let sent = 0;
  for (const { _id } of due) {
    const claimed = await Booking.updateOne(
      { _id, reminderSentAt: null },
      {
        $set: { reminderSentAt: now },
      }
    );
    if (claimed.modifiedCount === 0) continue;
    await sendClientTemplate(await loadBooking(_id), 'reminder');
    sent += 1;
  }
  return sent;
}
