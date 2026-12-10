import { MEDIA_LIBRARY } from '../config/constants.js';
import { logger } from '../core/logger.js';
import { lastReportAt, runLinkReport } from '../services/link-report.service.js';

/**
 * The nightly broken-links check (ADR-097). Daily, and once shortly after boot
 * unless the last report is recent: a host that restarts often would otherwise
 * either never run it or re-check every outside link on each restart.
 */

const run = async (): Promise<void> => {
  const last = await lastReportAt();
  if (last !== null && Date.now() - last.getTime() < MEDIA_LIBRARY.reportMinAgeMs) return;

  const report = await runLinkReport();
  logger.info(
    { broken: report.brokenLinks.length, skipped: report.skipped },
    'checked the site for broken links'
  );
};

const safeRun = (): void => {
  run().catch((error: unknown) => {
    logger.error({ err: error }, 'the broken-links check failed');
  });
};

/** `unref` so the timer never holds the process open on shutdown. */
export function startLinkReport(intervalMs = 24 * 60 * 60 * 1000): NodeJS.Timeout {
  setTimeout(safeRun, 120_000).unref();
  const timer = setInterval(safeRun, intervalMs);
  timer.unref();
  return timer;
}
