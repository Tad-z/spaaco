import { logger } from '../core/logger.js';
import { purgeExpiredTrash } from '../services/trash.service.js';

/**
 * Removes Trash items whose 30 days are up, with a media item's stored file
 * (ADR-077). Daily, and once shortly after boot, like the CV sweep: a host that
 * restarts more often than daily would otherwise never purge.
 */

const run = (): void => {
  void purgeExpiredTrash()
    .then((purged) => {
      if (purged > 0) logger.info({ purged }, 'purged expired Trash items');
    })
    .catch((error: unknown) => {
      logger.error({ err: error }, 'the Trash purge failed');
    });
};

/** `unref` so the timer never holds the process open on shutdown. */
export function startTrashPurge(intervalMs = 24 * 60 * 60 * 1000): NodeJS.Timeout {
  setTimeout(run, 90_000).unref();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}
