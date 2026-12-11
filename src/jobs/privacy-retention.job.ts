import { logger } from '../core/logger.js';
import { applyRetention } from '../services/privacy.service.js';

/**
 * T5's retention (ADR-144): messages, and bookings never engaged, older than
 * the firm's periods are deleted. Daily, and once shortly after boot.
 */

const run = (): void => {
  void applyRetention()
    .then((deleted) => {
      if (deleted.messages + deleted.bookings > 0) logger.info(deleted, 'applied retention');
    })
    .catch((error: unknown) => {
      logger.error({ err: error }, 'the retention job failed');
    });
};

/** `unref` so the timer never holds the process open on shutdown. */
export function startPrivacyRetention(intervalMs = 24 * 60 * 60 * 1000): NodeJS.Timeout {
  setTimeout(run, 120_000).unref();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}
