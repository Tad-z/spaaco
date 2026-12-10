import type { Types } from 'mongoose';
import { NotFoundError } from '../core/errors.js';
import { Booking, BookingLawyer, Person } from '../models/index.js';
import {
  addDays,
  computeFreeSlots,
  isFreeSlot,
  lagosDate,
  lagosInstant,
} from '../helpers/booking-slots.helper.js';
import type { DayRange, Interval, SlotInput } from '../helpers/booking-slots.helper.js';
import { publishedFilter, publishedPopulate } from '../helpers/published-filter.helper.js';
import { listPeopleByIds } from './person.service.js';
import type { PersonWithPhoto } from './person.service.js';
import type { MeetingMode } from '../types/api.js';
import { getBookingSettings } from './booking-setup.service.js';
import type { IBookingLawyer, IBookingSettings } from '../interfaces/booking.interface.js';

/**
 * Free slots, from the stored hours, time off, holidays and bookings fed to
 * the pure `computeFreeSlots` (ADR-111).
 */

type LawyerHours = Pick<IBookingLawyer, 'weeklyHours' | 'timeOff'> & { _id: Types.ObjectId };

export interface SlotOptions {
  /** The firm moving a booking: any later time today counts, not just the client's rule. */
  readonly asFirm?: boolean;
  /** A booking being moved does not block its own new time. */
  readonly excludeBooking?: Types.ObjectId;
  /** The length to look for, when it is an existing booking's rather than today's rule. */
  readonly meetingMinutes?: number;
  readonly now?: Date;
}

/** A lawyer clients can book: switched on, with a published profile. */
export async function findPublicLawyer(id: string): Promise<LawyerHours | null> {
  const lawyer = await BookingLawyer.findOne({ _id: id, bookable: true })
    .select('person weeklyHours timeOff meetingModes office')
    .lean<(LawyerHours & { person: Types.ObjectId }) | null>();
  if (!lawyer) return null;

  const live = await Person.exists({ _id: lawyer.person, ...publishedFilter() });
  return live ? lawyer : null;
}

async function inputFor(
  lawyer: LawyerHours,
  days: DayRange,
  settings: Omit<IBookingSettings, 'key'>,
  options: SlotOptions
): Promise<Omit<SlotInput, 'range'>> {
  // A day either side, so a meeting just across midnight still keeps its gap.
  const busy = await Booking.find({
    lawyer: lawyer._id,
    holdsSlot: true,
    ...(options.excludeBooking === undefined ? {} : { _id: { $ne: options.excludeBooking } }),
    startsAt: { $lt: lagosInstant(addDays(days.to, 2), '00:00') },
    endsAt: { $gt: lagosInstant(addDays(days.from, -1), '00:00') },
  })
    .select('startsAt endsAt')
    .lean<{ startsAt: Date; endsAt: Date }[]>();

  return {
    now: options.now ?? new Date(),
    rules: {
      meetingMinutes: options.meetingMinutes ?? settings.meetingMinutes,
      gapMinutes: settings.gapMinutes,
      horizonWeeks: settings.horizonWeeks,
      earliest: options.asFirm === true ? 'same_day' : settings.earliest,
    },
    weeklyHours: lawyer.weeklyHours,
    timeOff: lawyer.timeOff,
    holidays: settings.publicHolidays,
    busy: busy.map((meeting) => ({ start: meeting.startsAt, end: meeting.endsAt })),
  };
}

export async function slotsFor(
  lawyer: LawyerHours,
  days: DayRange,
  options: SlotOptions = {}
): Promise<{ meetingMinutes: number; slots: Interval[] }> {
  const settings = await getBookingSettings();
  const input = await inputFor(lawyer, days, settings, options);
  return {
    meetingMinutes: input.rules.meetingMinutes,
    slots: computeFreeSlots({ ...input, range: days }),
  };
}

/** The public Book Time step. */
export async function publicSlots(
  lawyerId: string,
  days: DayRange
): Promise<{ meetingMinutes: number; slots: Interval[] }> {
  const lawyer = await findPublicLawyer(lawyerId);
  if (!lawyer) throw new NotFoundError('Lawyer');
  return slotsFor(lawyer, days);
}

/** Whether a meeting may start at exactly `start` with this lawyer. */
export async function isLawyerFree(
  lawyer: LawyerHours,
  start: Date,
  options: SlotOptions = {}
): Promise<boolean> {
  const settings = await getBookingSettings();
  const day = lagosDate(start);
  return isFreeSlot(await inputFor(lawyer, { from: day, to: day }, settings, options), start);
}

export interface PublicLawyer {
  readonly _id: Types.ObjectId;
  readonly person: PersonWithPhoto;
  readonly office: { _id: Types.ObjectId; slug: string; name: string } | null;
  readonly meetingModes: MeetingMode[];
}

/** The Select Staff step: bookable lawyers with published profiles, in directory order. */
export async function listPublicLawyers(): Promise<PublicLawyer[]> {
  const lawyers = await BookingLawyer.find({ bookable: true, 'weeklyHours.0': { $exists: true } })
    .populate({ ...publishedPopulate('office'), select: 'slug name' })
    .select('person office meetingModes')
    .lean<
      {
        _id: Types.ObjectId;
        person: Types.ObjectId;
        office: PublicLawyer['office'];
        meetingModes: MeetingMode[];
      }[]
    >();

  const people = await listPeopleByIds(lawyers.map((lawyer) => lawyer.person));
  return people.flatMap((person) => {
    const lawyer = lawyers.find((entry) => entry.person.equals(person._id));
    return lawyer === undefined ? [] : [{ ...lawyer, person }];
  });
}
