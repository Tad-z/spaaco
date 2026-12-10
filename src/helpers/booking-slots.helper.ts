/**
 * Free meeting slots for one lawyer (ADR-111).
 *
 * Pure: everything it needs is passed in, so the rules are unit-tested without
 * a database. Times are stored in UTC and reasoned about in Lagos, which is
 * UTC+1 all year (no daylight saving), so plain `Date` arithmetic with a fixed
 * offset is exact and no date library is needed.
 *
 * A "date" here is a Lagos calendar day as `YYYY-MM-DD`; a "time" is `HH:MM`.
 */

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type Earliest = 'same_day' | 'next_day' | 'next_working_day';

export interface WeeklyWindow {
  readonly day: Weekday;
  readonly start: string;
  readonly end: string;
}

export interface DayRange {
  /** First Lagos day, inclusive. */
  readonly from: string;
  /** Last Lagos day, inclusive. */
  readonly to: string;
}

export interface SlotRules {
  readonly meetingMinutes: number;
  /** Kept free either side of an existing meeting. */
  readonly gapMinutes: number;
  /** How far ahead clients can book. */
  readonly horizonWeeks: number;
  readonly earliest: Earliest;
}

export interface Interval {
  readonly start: Date;
  readonly end: Date;
}

export interface SlotInput {
  readonly range: DayRange;
  readonly now: Date;
  readonly rules: SlotRules;
  readonly weeklyHours: readonly WeeklyWindow[];
  /** The lawyer's leave, court days and so on: whole Lagos days. */
  readonly timeOff: readonly DayRange[];
  /** Lagos days nobody is bookable. */
  readonly holidays: readonly string[];
  /** Meetings the lawyer already has. */
  readonly busy: readonly Interval[];
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Africa/Lagos is UTC+1, with no daylight saving. */
export const LAGOS_OFFSET_MS = 60 * MINUTE;

const WEEKDAYS: readonly Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const toMinutes = (time: string): number => {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
};

const dayStartUtc = (date: string): number => Date.parse(`${date}T00:00:00Z`) - LAGOS_OFFSET_MS;

/** The Lagos calendar day an instant falls on. */
export const lagosDate = (instant: Date): string =>
  new Date(instant.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);

/** `HH:MM` on a Lagos day, as the UTC instant it is. */
export const lagosInstant = (date: string, time: string): Date =>
  new Date(dayStartUtc(date) + toMinutes(time) * MINUTE);

export const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export const weekdayOf = (date: string): Weekday =>
  WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? 'sun';

/** Monday to Friday, and not a public holiday. */
export const isWorkingDay = (date: string, holidays: ReadonlySet<string>): boolean =>
  !['sat', 'sun'].includes(weekdayOf(date)) && !holidays.has(date);

/** The first instant a client may book from, under the "earliest booking" rule. */
export function earliestStart(now: Date, earliest: Earliest, holidays: ReadonlySet<string>): Date {
  if (earliest === 'same_day') return now;

  let day = addDays(lagosDate(now), 1);
  if (earliest === 'next_working_day') {
    while (!isWorkingDay(day, holidays)) day = addDays(day, 1);
  }
  return lagosInstant(day, '00:00');
}

const inRanges = (date: string, ranges: readonly DayRange[]): boolean =>
  ranges.some((range) => range.from <= date && date <= range.to);

/** Whether `[start, end)` comes within `gap` of any busy meeting. */
const clashes = (start: number, end: number, busy: readonly Interval[], gap: number): boolean =>
  busy.some(
    (meeting) => start < meeting.end.getTime() + gap && meeting.start.getTime() < end + gap
  );

/**
 * Every free slot in the range, earliest first.
 *
 * Slots start at the beginning of each window and follow one another by the
 * meeting length (the design's 10:00, 10:30, 11:00 for 30 minutes); the gap
 * applies only around meetings already booked. The range is clipped to the
 * earliest-booking rule and the horizon, so asking beyond either is not an
 * error, just an empty answer.
 */
export function computeFreeSlots(input: SlotInput): Interval[] {
  const { rules, now } = input;
  const holidays = new Set(input.holidays);
  const earliest = earliestStart(now, rules.earliest, holidays).getTime();
  const lastDay = addDays(lagosDate(now), rules.horizonWeeks * 7);
  const length = rules.meetingMinutes * MINUTE;
  const gap = rules.gapMinutes * MINUTE;

  const slots: Interval[] = [];
  const from = input.range.from > lagosDate(now) ? input.range.from : lagosDate(now);
  const to = input.range.to < lastDay ? input.range.to : lastDay;

  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (holidays.has(day) || inRanges(day, input.timeOff)) continue;

    const weekday = weekdayOf(day);
    for (const window of input.weeklyHours.filter((entry) => entry.day === weekday)) {
      const close = lagosInstant(day, window.end).getTime();
      for (let start = lagosInstant(day, window.start).getTime(); start + length <= close;) {
        if (start >= earliest && !clashes(start, start + length, input.busy, gap)) {
          slots.push({ start: new Date(start), end: new Date(start + length) });
        }
        start += length;
      }
    }
  }

  return slots.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Whether a meeting may start at exactly `start` under the same rules. */
export function isFreeSlot(input: Omit<SlotInput, 'range'>, start: Date): boolean {
  const day = lagosDate(start);
  return computeFreeSlots({ ...input, range: { from: day, to: day } }).some(
    (slot) => slot.start.getTime() === start.getTime()
  );
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "Tuesday 1 December 2026 at 10:00", in Lagos time, for emails. */
export function formatLagos(instant: Date): string {
  const local = new Date(instant.getTime() + LAGOS_OFFSET_MS);
  const time = local.toISOString().slice(11, 16);
  return `${DAY_NAMES[local.getUTCDay()] ?? ''} ${String(local.getUTCDate())} ${
    MONTH_NAMES[local.getUTCMonth()] ?? ''
  } ${String(local.getUTCFullYear())} at ${time}`;
}

/** "2026-12-01 10:00", in Lagos time, for spreadsheets and history lines. */
export const shortLagos = (instant: Date): string =>
  new Date(instant.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
