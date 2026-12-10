/**
 * When a role closes itself (ADR-088): at the end of its closing date in Lagos,
 * 23:59 WAT. WAT is UTC+1 all year (no daylight saving), so plain arithmetic
 * is enough.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WAT_OFFSET_MS = 60 * 60 * 1000;

/** The instant today began in Lagos. A closing date on or after it is still open. */
export function startOfWatDay(now: Date): Date {
  const watDay = Math.floor((now.getTime() + WAT_OFFSET_MS) / DAY_MS);
  return new Date(watDay * DAY_MS - WAT_OFFSET_MS);
}

export interface ClosingRule {
  readonly isOpen?: boolean | null;
  readonly autoClose?: boolean | null;
  readonly closingDate?: Date | null;
}

/** Closed by hand, or past the end of its closing date when it closes itself. */
export function isJobClosed(job: ClosingRule, now: Date = new Date()): boolean {
  if (job.isOpen === false) return true;
  if (job.autoClose === false || !job.closingDate) return false;
  return job.closingDate.getTime() < startOfWatDay(now).getTime();
}
