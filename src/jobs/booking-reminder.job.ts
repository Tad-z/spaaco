import { logger } from '../core/logger.js';
import { sendDueReminders } from '../services/booking.service.js';

/**
 * The day-before booking reminders (ADR-113). Every 15 minutes, so a reminder
 * goes out within a quarter of an hour of 09:00 Lagos time, and a host that
 * slept through 09:00 still sends that day's on waking.
 */
export async function runBookingReminders(now: Date = new Date()): Promise<number> {
  const sent = await sendDueReminders(now);
  // The count only: a reminder names a client.
  if (sent > 0) logger.info({ sent }, 'booking reminders sent');
  return sent;
}

/** `unref` so the timer never holds the process open on shutdown. */
export function startBookingReminders(intervalMs = 15 * 60 * 1000): NodeJS.Timeout {
  const run = (): void => {
    runBookingReminders().catch((error: unknown) => {
      logger.error({ err: error }, 'the booking reminder run failed');
    });
  };

  setTimeout(run, 15_000).unref();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}
