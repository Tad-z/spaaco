import type { Types } from 'mongoose';
import type { IConsent } from './enquiry.interface.js';
import type {
  BookingEarliest,
  BookingStatus,
  MeetingMode,
  PersonRole,
  TimeOffType,
  Weekday,
} from '../types/api.js';

/** One stretch of a weekday, Lagos time (`HH:MM`). */
export interface IWeeklyWindow {
  day: Weekday;
  start: string;
  end: string;
}

/** Whole Lagos days, `YYYY-MM-DD`, inclusive. */
export interface ITimeOff {
  _id: Types.ObjectId;
  from: string;
  to: string;
  type: TimeOffType;
}

/** Someone from Our People that clients can book (ADR-111). */
export interface IBookingLawyer {
  person: Types.ObjectId;
  office?: Types.ObjectId | null;
  meetingModes: MeetingMode[];
  weeklyHours: IWeeklyWindow[];
  bookable: boolean;
  timeOff: ITimeOff[];
  createdAt: Date;
  updatedAt: Date;
}

export interface IBookingEmailTemplate {
  subject: string;
  body: string;
}

export interface IBookingEmails {
  received: IBookingEmailTemplate;
  confirmed: IBookingEmailTemplate;
  lawyerNew: IBookingEmailTemplate;
  reminder: IBookingEmailTemplate;
}

/** Meeting rules, public holidays and the booking emails: one document (ADR-111). */
export interface IBookingSettings {
  key: 'bookings';
  meetingMinutes: 30 | 45 | 60;
  gapMinutes: number;
  horizonWeeks: number;
  earliest: BookingEarliest;
  /** Lagos days nobody is bookable, `YYYY-MM-DD`. */
  publicHolidays: string[];
  confirmationMessage: string;
  remindDayBefore: boolean;
  attachIcs: boolean;
  replyTo?: string | null;
  emails: IBookingEmails;
}

export interface IBookingNote {
  _id: Types.ObjectId;
  text: string;
  by?: Types.ObjectId | null;
  byName?: string | null;
  at: Date;
}

/** One line of a booking's history, written as the dashboard shows it. */
export interface IBookingHistory {
  at: Date;
  action: string;
  text: string;
  byName?: string | null;
}

export interface IBookingMatter {
  name?: string | null;
  practiceArea?: Types.ObjectId | null;
  lead?: Types.ObjectId | null;
}

/**
 * A Discuss a Mandate booking: an enquiry with a lawyer and a time (ADR-112).
 * Personal data throughout; `.claude/rules/submissions.md` applies.
 */
export interface IBooking {
  reference: string;
  fullName: string;
  organization?: string | null;
  email: string;
  phone?: string | null;
  summary: string;
  consent: IConsent;
  ipHash: string;
  userAgent?: string | null;
  lawyer: Types.ObjectId;
  office?: Types.ObjectId | null;
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  mode: MeetingMode;
  status: BookingStatus;
  /** Derived from `status`; a unique index on it stops two bookings taking one slot. */
  holdsSlot: boolean;
  conflictNote?: string | null;
  matter?: IBookingMatter | null;
  remind: boolean;
  reminderSentAt?: Date | null;
  notes: IBookingNote[];
  history: IBookingHistory[];
  createdAt: Date;
  updatedAt: Date;
}

/** A lawyer's profile, as far as bookings need it. */
export interface IBookingPersonDoc {
  _id: Types.ObjectId;
  slug: string;
  honorific?: string | null;
  firstName: string;
  lastName: string;
  postNominals?: string | null;
  role: PersonRole;
  jobTitle?: string | null;
  email?: string | null;
}

export interface IBookingOfficeDoc {
  _id: Types.ObjectId;
  slug: string;
  name: string;
  address?: string;
}

/** A bookable lawyer with their profile and office populated. */
export interface IBookingLawyerDoc extends Omit<
  IBookingLawyer,
  'person' | 'office' | 'createdAt' | 'updatedAt'
> {
  _id: Types.ObjectId;
  person: IBookingPersonDoc | null;
  office: IBookingOfficeDoc | null;
}

/** A booking with its lawyer, office and practice areas populated. */
export interface IBookingDoc extends Omit<IBooking, 'lawyer' | 'office'> {
  _id: Types.ObjectId;
  lawyer: IBookingLawyerDoc | null;
  office: IBookingOfficeDoc | null;
}
