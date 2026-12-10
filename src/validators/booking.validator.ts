import { z } from 'zod';
import { objectId } from './common.validator.js';
import { enquiryBody } from './submission.validator.js';
import {
  BOOKING_EARLIEST,
  BOOKING_STATUSES,
  MEETING_MODES,
  TIME_OFF_TYPES,
  WEEKDAYS,
} from '../constants/enums.js';
import { BOOKINGS, PAGINATION } from '../config/constants.js';

/** Bookings (ADR-111 to ADR-113). Dates are Lagos days, times Lagos `HH:MM`. */

const DAY_MS = 24 * 60 * 60 * 1000;

export const lagosDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date as YYYY-MM-DD')
  .refine((value) => new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), {
    message: 'must be a real date',
  });

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be a time as HH:MM');

const daysBetween = (from: string, to: string): number =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;

/** A `from`–`to` day range of at most `max` days, both inclusive. */
const withinDays =
  (max: number) =>
  (value: { from: string; to: string }, context: z.RefinementCtx): void => {
    if (value.from > value.to) {
      context.addIssue({ code: 'custom', path: ['to'], message: 'from must not be after to' });
    } else if (daysBetween(value.from, value.to) >= max) {
      context.addIssue({ code: 'custom', path: ['to'], message: `at most ${String(max)} days` });
    }
  };

const range = { from: lagosDay, to: lagosDay };

const weeklyWindow = z
  .object({ day: z.enum(WEEKDAYS.values), start: clock, end: clock })
  .strict()
  .refine((value) => value.start < value.end, {
    message: 'end must be after start',
    path: ['end'],
  });

const meetingModes = z
  .array(z.enum(MEETING_MODES.values))
  .min(1)
  .refine((modes) => new Set(modes).size === modes.length, { message: 'must not repeat' });

export const bookingLawyerWrite = z
  .object({
    office: objectId.nullable(),
    meetingModes,
    weeklyHours: z.array(weeklyWindow).max(21),
    bookable: z.boolean().default(true),
  })
  .strict();

export const bookingLawyerCreate = bookingLawyerWrite.extend({ person: objectId }).strict();

export const timeOffWrite = z
  .object({
    ...range,
    type: z.enum(TIME_OFF_TYPES.values),
  })
  .strict()
  .superRefine(withinDays(366));

const emailTemplate = z
  .object({
    subject: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(5000),
  })
  .strict();

export const bookingSettingsBody = z
  .object({
    meetingMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
    gapMinutes: z.number().int().min(0).max(120),
    horizonWeeks: z.number().int().min(1).max(26),
    earliest: z.enum(BOOKING_EARLIEST.values),
    publicHolidays: z.array(lagosDay).max(60),
    confirmationMessage: z.string().trim().min(1).max(300),
    remindDayBefore: z.boolean(),
    attachIcs: z.boolean(),
    replyTo: z.string().trim().toLowerCase().email().max(254).nullable(),
    emails: z
      .object({
        received: emailTemplate,
        confirmed: emailTemplate,
        lawyerNew: emailTemplate,
        reminder: emailTemplate,
      })
      .strict(),
  })
  .strict();

// Not strict, like the other public reads: the site may add `?preview=true`.
export const slotsQuery = z
  .object({ ...range, lawyer: objectId })
  .superRefine(withinDays(BOOKINGS.maxSlotDays));

export type BookingLawyerWriteBody = z.infer<typeof bookingLawyerWrite>;
export type BookingLawyerCreateBody = z.infer<typeof bookingLawyerCreate>;
export type TimeOffBody = z.infer<typeof timeOffWrite>;
export type BookingSettingsBody = z.infer<typeof bookingSettingsBody>;
export type SlotsQuery = z.infer<typeof slotsQuery>;

/** The public booking: the enquiry form plus a lawyer, a time and how to meet (ADR-112). */
export const bookingBody = enquiryBody
  .omit({ preferredOffice: true, practiceArea: true })
  .extend({
    lawyer: objectId,
    startsAt: z.string().datetime({ offset: true }),
    mode: z.enum(MEETING_MODES.values),
    sourcePath: z
      .string()
      .trim()
      .max(300)
      .regex(/^\/[^\s]*$/, 'must be a site path')
      .optional(),
  })
  .strict();

export type BookingBody = z.infer<typeof bookingBody>;

/** The inbox's filters, shared by the list and the CSV export. */
const inboxFilters = {
  status: z.enum(BOOKING_STATUSES.values).optional(),
  lawyer: objectId.optional(),
  office: objectId.optional(),
  q: z.string().trim().min(1).max(100).optional(),
};

export const listBookingsQuery = z
  .object({
    ...inboxFilters,
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(PAGINATION.maxPageSize).default(20),
  })
  .strict();

export const exportBookingsQuery = z.object(inboxFilters).strict();

export const calendarQuery = z
  .object({
    ...range,
    status: z.enum(BOOKING_STATUSES.values).optional(),
    lawyer: objectId.optional(),
    office: objectId.optional(),
  })
  .strict()
  .superRefine(withinDays(BOOKINGS.maxCalendarDays));

export const adminSlotsQuery = z
  .object(range)
  .strict()
  .superRefine(withinDays(BOOKINGS.maxSlotDays));

/** The moves whose dialogs offer to email the client the firm's own words (B6–B8). */
const CLIENT_MESSAGES: readonly string[] = ['declined', 'cancelled', 'engaged'];

export const statusChangeBody = z
  .object({
    status: z.enum(BOOKING_STATUSES.values),
    /** Why it was declined or cancelled; the firm's eyes only. */
    reason: z.string().trim().min(1).max(200).optional(),
    /** The note for the partner when putting it on hold. */
    note: z.string().trim().min(1).max(1000).optional(),
    /** The firm's own message to the client, sent when `notifyClient` is set. */
    message: z.string().trim().min(1).max(2000).optional(),
    notifyClient: z.boolean().default(false),
    remind: z.boolean().optional(),
    matter: z
      .object({
        name: z.string().trim().min(1).max(200).nullable().optional(),
        practiceArea: objectId.nullable().optional(),
        lead: objectId.nullable().optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((value) => value.status !== 'on_hold' || value.note !== undefined, {
    message: 'a note for the partner is required',
    path: ['note'],
  })
  .refine((value) => !value.notifyClient || CLIENT_MESSAGES.includes(value.status), {
    message: 'the client is emailed a message only when declining, cancelling or engaging',
    path: ['notifyClient'],
  })
  .refine((value) => !value.notifyClient || value.message !== undefined, {
    message: 'a message is required to email the client',
    path: ['message'],
  });

export const rescheduleBody = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
    notifyClient: z.boolean().default(true),
    message: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

export const reassignBody = z
  .object({
    lawyer: objectId,
    notifyClient: z.boolean().default(true),
    message: z.string().trim().min(1).max(2000).optional(),
    notifyNewLawyer: z.boolean().default(true),
    notifyPreviousLawyer: z.boolean().default(true),
  })
  .strict();

export const noteBody = z.object({ text: z.string().trim().min(1).max(2000) }).strict();

export type ListBookingsQuery = z.infer<typeof listBookingsQuery>;
export type ExportBookingsQuery = z.infer<typeof exportBookingsQuery>;
export type CalendarQuery = z.infer<typeof calendarQuery>;
export type AdminSlotsQuery = z.infer<typeof adminSlotsQuery>;
export type StatusChangeBody = z.infer<typeof statusChangeBody>;
export type RescheduleBody = z.infer<typeof rescheduleBody>;
export type ReassignBody = z.infer<typeof reassignBody>;
export type NoteBody = z.infer<typeof noteBody>;
