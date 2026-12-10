import { logger } from '../core/logger.js';
import { countJobsClosedBetween } from '../services/job.service.js';
import { invalidateEntity } from '../services/cache.service.js';

/**
 * Roles close themselves at 23:59 WAT (ADR-088). The public queries already
 * leave them out after that; this tells the cache and the frontend, so a
 * cached Careers page does not keep showing a closed role.
 *
 * Every 5 minutes it looks back to the previous run; the first run looks back
 * a day, so a host that slept through midnight still revalidates on waking.
 */

export async function revalidateClosedJobs(since: Date, now: Date = new Date()): Promise<number> {
  const closed = await countJobsClosedBetween(since, now);
  if (closed > 0) {
    invalidateEntity('job');
    logger.info({ closed }, 'roles closed at the end of their closing date');
  }
  return closed;
}

/** `unref` so the timer never holds the process open on shutdown. */
export function startJobClosing(intervalMs = 5 * 60 * 1000): NodeJS.Timeout {
  let since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const run = (): void => {
    const now = new Date();
    void revalidateClosedJobs(since, now)
      .then(() => {
        since = now;
      })
      .catch((error: unknown) => {
        logger.error({ err: error }, 'the closed-roles check failed');
      });
  };

  setTimeout(run, 10_000).unref();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}
