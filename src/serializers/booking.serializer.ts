import type { Types } from 'mongoose';
import { toDisplayName, toRoleLabel, toSummary } from './person.serializer.js';
import type { PersonSummarySource } from './person.serializer.js';
import type {
  BookableLawyer,
  BookingAdmin,
  BookingCalendar,
  BookingLawyerAdmin,
  BookingRef,
  BookingSettings,
  BookingSlots,
  BookingStatus,
  Schemas,
  TimeOffType,
} from '../types/api.js';
import type {
  IBookingDoc,
  IBookingLawyerDoc,
  IBookingOfficeDoc,
  IBookingSettings,
} from '../interfaces/booking.interface.js';
import type { Interval } from '../helpers/booking-slots.helper.js';

/** Bookings as the site and the dashboard see them (ADR-111, ADR-112). */

const ISO = (value: Date): string => value.toISOString();

export const officeRef = (
  office: IBookingOfficeDoc | null | undefined
): { id: string; slug: string; name: string } | null =>
  office ? { id: office._id.toString(), slug: office.slug, name: office.name } : null;

export function toBookableLawyer(lawyer: {
  _id: Types.ObjectId;
  person: PersonSummarySource;
  office: IBookingOfficeDoc | null;
  meetingModes: BookableLawyer['meetingModes'];
}): BookableLawyer {
  return {
    id: lawyer._id.toString(),
    person: toSummary(lawyer.person),
    office: officeRef(lawyer.office),
    meetingModes: lawyer.meetingModes,
  };
}

export const lawyerName = (lawyer: IBookingLawyerDoc | null | undefined): string =>
  lawyer?.person ? toDisplayName(lawyer.person) : 'the firm';

export function toBookingLawyerAdmin(lawyer: IBookingLawyerDoc): BookingLawyerAdmin {
  const person = lawyer.person;
  return {
    id: lawyer._id.toString(),
    person: person
      ? {
          id: person._id.toString(),
          slug: person.slug,
          displayName: toDisplayName(person),
          roleLabel: toRoleLabel(person.role, person.jobTitle),
        }
      : null,
    office: officeRef(lawyer.office),
    meetingModes: lawyer.meetingModes,
    weeklyHours: lawyer.weeklyHours.map(({ day, start, end }) => ({ day, start, end })),
    bookable: lawyer.bookable,
    timeOff: lawyer.timeOff.map((entry) => ({
      id: entry._id.toString(),
      from: entry.from,
      to: entry.to,
      type: entry.type,
    })),
  };
}

export const toBookingSlots = (
  lawyerId: string,
  result: { meetingMinutes: number; slots: Interval[] }
): BookingSlots => ({
  lawyer: lawyerId,
  meetingMinutes: result.meetingMinutes,
  slots: result.slots.map((slot) => ({ start: ISO(slot.start), end: ISO(slot.end) })),
});

export const toBookingRef = (booking: {
  _id: Types.ObjectId;
  reference: string;
  fullName: string;
  startsAt: Date;
  status: string;
}): BookingRef => ({
  id: booking._id.toString(),
  reference: booking.reference,
  fullName: booking.fullName,
  startsAt: ISO(booking.startsAt),
  status: booking.status as BookingStatus,
});

/** Admin read = PUT body: only the fields the firm edits. */
export const toBookingSettings = (settings: Omit<IBookingSettings, 'key'>): BookingSettings => ({
  meetingMinutes: settings.meetingMinutes,
  gapMinutes: settings.gapMinutes,
  horizonWeeks: settings.horizonWeeks,
  earliest: settings.earliest,
  publicHolidays: [...settings.publicHolidays],
  confirmationMessage: settings.confirmationMessage,
  remindDayBefore: settings.remindDayBefore,
  attachIcs: settings.attachIcs,
  replyTo: settings.replyTo ?? null,
  emails: {
    received: { subject: settings.emails.received.subject, body: settings.emails.received.body },
    confirmed: { subject: settings.emails.confirmed.subject, body: settings.emails.confirmed.body },
    lawyerNew: { subject: settings.emails.lawyerNew.subject, body: settings.emails.lawyerNew.body },
    reminder: { subject: settings.emails.reminder.subject, body: settings.emails.reminder.body },
  },
});

const lawyerRef = (lawyer: IBookingLawyerDoc | null): Schemas['BookingLawyerRef'] | null =>
  lawyer ? { id: lawyer._id.toString(), displayName: lawyerName(lawyer) } : null;

/** A booking for the dashboard. `ipHash` and the user agent are never returned. */
export function toBookingAdmin(booking: IBookingDoc): BookingAdmin {
  return {
    id: booking._id.toString(),
    reference: booking.reference,
    status: booking.status,
    fullName: booking.fullName,
    organization: booking.organization ?? null,
    email: booking.email,
    phone: booking.phone ?? null,
    summary: booking.summary,
    lawyer: lawyerRef(booking.lawyer),
    office: officeRef(booking.office),
    startsAt: ISO(booking.startsAt),
    durationMinutes: booking.durationMinutes,
    mode: booking.mode,
    conflictNote: booking.conflictNote ?? null,
    notes: booking.notes.map((note) => ({
      id: note._id.toString(),
      text: note.text,
      byName: note.byName ?? null,
      at: ISO(note.at),
    })),
    history: booking.history.map((entry) => ({
      at: ISO(entry.at),
      action: entry.action,
      text: entry.text,
      byName: entry.byName ?? null,
    })),
    createdAt: ISO(booking.createdAt),
  };
}

export const toBookingCalendar = (calendar: {
  items: IBookingDoc[];
  timeOff: { lawyer: IBookingLawyerDoc; from: string; to: string; type: TimeOffType }[];
}): BookingCalendar => ({
  bookings: calendar.items.map(toBookingAdmin),
  timeOff: calendar.timeOff.map((entry) => ({
    lawyer: { id: entry.lawyer._id.toString(), displayName: lawyerName(entry.lawyer) },
    from: entry.from,
    to: entry.to,
    type: entry.type,
  })),
});
