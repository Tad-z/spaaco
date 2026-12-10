import type { Types } from 'mongoose';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { Booking, BookingLawyer, BookingSettings, Office, Person } from '../models/index.js';
import { record } from './audit.service.js';
import { lagosInstant, addDays } from '../helpers/booking-slots.helper.js';
import {
  DEFAULT_BOOKING_EMAILS,
  DEFAULT_CONFIRMATION_MESSAGE,
} from '../templates/emails/booking.template.js';
import type { IBookingLawyerDoc, IBookingSettings } from '../interfaces/booking.interface.js';
import type {
  BookingLawyerCreateBody,
  BookingLawyerWriteBody,
  BookingSettingsBody,
  TimeOffBody,
} from '../validators/booking.validator.js';

/**
 * What bookings are built on (ADR-111): the meeting rules, public holidays and
 * emails in one settings document, and the lawyers clients can book with
 * their weekly hours and time off.
 */

export interface ActorContext {
  readonly actorId?: Types.ObjectId;
}

export const DEFAULT_BOOKING_SETTINGS: Omit<IBookingSettings, 'key'> = {
  meetingMinutes: 30,
  gapMinutes: 15,
  horizonWeeks: 6,
  earliest: 'next_working_day',
  publicHolidays: [],
  confirmationMessage: DEFAULT_CONFIRMATION_MESSAGE,
  remindDayBefore: true,
  attachIcs: true,
  replyTo: null,
  emails: DEFAULT_BOOKING_EMAILS,
};

/** The settings, or the defaults until the firm first saves them. */
export async function getBookingSettings(): Promise<Omit<IBookingSettings, 'key'>> {
  const stored = await BookingSettings.findOne({ key: 'bookings' })
    .select('-_id -key -createdAt -updatedAt -__v')
    .lean<Omit<IBookingSettings, 'key'> | null>();
  return stored ?? DEFAULT_BOOKING_SETTINGS;
}

export async function replaceBookingSettings(
  body: BookingSettingsBody,
  context: ActorContext = {}
): Promise<Omit<IBookingSettings, 'key'>> {
  await BookingSettings.findOneAndUpdate(
    { key: 'bookings' },
    { $set: { ...body, key: 'bookings' } },
    { upsert: true, runValidators: true }
  );
  await record({
    action: 'booking_settings.update',
    entity: 'booking_settings',
    actor: context.actorId ?? null,
  });
  return getBookingSettings();
}

const PERSON_FIELDS = 'slug honorific firstName lastName postNominals role jobTitle email';

const sortTimeOff = (lawyer: IBookingLawyerDoc): IBookingLawyerDoc => ({
  ...lawyer,
  timeOff: [...lawyer.timeOff].sort((a, b) => a.from.localeCompare(b.from)),
});

export async function listBookingLawyers(
  filter: Record<string, unknown> = {}
): Promise<IBookingLawyerDoc[]> {
  const lawyers = await BookingLawyer.find(filter)
    .populate({ path: 'person', select: PERSON_FIELDS })
    .populate({ path: 'office', select: 'slug name address' })
    .lean<IBookingLawyerDoc[]>();
  return lawyers
    .map(sortTimeOff)
    .sort((a, b) => (a.person?.lastName ?? '').localeCompare(b.person?.lastName ?? ''));
}

export async function getBookingLawyer(id: string | Types.ObjectId): Promise<IBookingLawyerDoc> {
  const [lawyer] = await listBookingLawyers({ _id: id });
  if (!lawyer) throw new NotFoundError('Lawyer');
  return lawyer;
}

async function assertOffice(office: string | null): Promise<void> {
  if (office === null) return;
  if (!(await Office.exists({ _id: office }))) {
    throw new ValidationError('That office does not exist', [
      { path: 'office', message: 'not found' },
    ]);
  }
}

export async function createBookingLawyer(
  body: BookingLawyerCreateBody,
  context: ActorContext = {}
): Promise<IBookingLawyerDoc> {
  if (!(await Person.exists({ _id: body.person }))) {
    throw new ValidationError('That person is not in Our People', [
      { path: 'person', message: 'not found' },
    ]);
  }
  await assertOffice(body.office);
  if (await BookingLawyer.exists({ person: body.person })) {
    throw new ConflictError('That person is already bookable');
  }

  const created = await BookingLawyer.create({ ...body, timeOff: [] });
  await record({
    action: 'booking_lawyer.create',
    entity: 'booking_lawyer',
    entityId: created._id,
    actor: context.actorId ?? null,
  });
  return getBookingLawyer(created._id);
}

export async function replaceBookingLawyer(
  id: string,
  body: BookingLawyerWriteBody,
  context: ActorContext = {}
): Promise<IBookingLawyerDoc> {
  await assertOffice(body.office);
  const updated = await BookingLawyer.findByIdAndUpdate(
    id,
    { $set: body },
    { runValidators: true }
  );
  if (!updated) throw new NotFoundError('Lawyer');

  await record({
    action: 'booking_lawyer.update',
    entity: 'booking_lawyer',
    entityId: updated._id,
    actor: context.actorId ?? null,
  });
  return getBookingLawyer(id);
}

/** The bookings a lawyer already has on some days, still holding the time. */
export async function bookingsOnDays(
  lawyer: Types.ObjectId | string,
  from: string,
  to: string
): Promise<
  { _id: Types.ObjectId; reference: string; fullName: string; startsAt: Date; status: string }[]
> {
  return Booking.find({
    lawyer,
    holdsSlot: true,
    startsAt: { $gte: lagosInstant(from, '00:00'), $lt: lagosInstant(addDays(to, 1), '00:00') },
  })
    .select('reference fullName startsAt status')
    .sort({ startsAt: 1 })
    .lean();
}

export async function addTimeOff(
  id: string,
  body: TimeOffBody,
  context: ActorContext = {}
): Promise<{ lawyer: IBookingLawyerDoc; affected: Awaited<ReturnType<typeof bookingsOnDays>> }> {
  const updated = await BookingLawyer.findByIdAndUpdate(
    id,
    { $push: { timeOff: body } },
    { runValidators: true }
  );
  if (!updated) throw new NotFoundError('Lawyer');

  await record({
    action: 'booking_lawyer.time_off',
    entity: 'booking_lawyer',
    entityId: updated._id,
    actor: context.actorId ?? null,
    meta: { from: body.from, to: body.to, type: body.type },
  });

  const [lawyer, affected] = await Promise.all([
    getBookingLawyer(id),
    bookingsOnDays(updated._id, body.from, body.to),
  ]);
  return { lawyer, affected };
}
