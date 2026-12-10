/**
 * A one-event iCalendar file (RFC 5545), built by hand: the attachment that
 * puts a confirmed meeting in the client's calendar (ADR-113).
 *
 * Times are written in UTC (`Z`), so no time-zone block is needed and every
 * calendar shows the meeting in its own local time.
 */

export interface IcsEvent {
  /** Stable per booking, so a rescheduled invite replaces the old one. */
  readonly uid: string;
  /** Must grow with each update of the same event. */
  readonly sequence: number;
  readonly start: Date;
  readonly end: Date;
  readonly summary: string;
  readonly description: string;
  readonly location: string;
  readonly now?: Date;
}

const stamp = (date: Date): string =>
  date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** Commas, semicolons, backslashes and newlines are escaped in text values. */
const text = (value: string): string =>
  value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

export function buildIcs(event: IcsEvent): string {
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SPA Ajibade & Co.//Bookings//EN',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      `UID:${event.uid}`,
      `SEQUENCE:${String(event.sequence)}`,
      `DTSTAMP:${stamp(event.now ?? new Date())}`,
      `DTSTART:${stamp(event.start)}`,
      `DTEND:${stamp(event.end)}`,
      `SUMMARY:${text(event.summary)}`,
      `DESCRIPTION:${text(event.description)}`,
      `LOCATION:${text(event.location)}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n') + '\r\n'
  );
}
