import { logger } from '../core/logger.js';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import type { AdminCollection } from '../constants/content-collections.js';
import { dueDrafts } from '../services/draft.service.js';
import { publishSingleton, singletonConfigForDraft } from '../services/singleton.service.js';
import { applyDraftAndPublish } from '../services/content-draft.service.js';

/**
 * Publishes scheduled drafts when their time comes (ADR-075).
 *
 * Every minute, and once at boot so a restart catches up on anything that
 * came due while the process was down. Each draft is published as the person
 * who scheduled it. One that fails is logged and stays scheduled, so the next
 * tick tries again rather than losing it.
 *
 * It runs only while the process runs: on a host that sleeps when idle, a
 * schedule fires when the host next wakes (docs/RUNBOOK.md).
 */

const isCollection = (entity: string): entity is AdminCollection => entity in CONTENT_COLLECTIONS;

export async function publishDueDrafts(now: Date = new Date()): Promise<number> {
  let published = 0;

  for (const draft of await dueDrafts(now)) {
    const context = { actorId: draft.scheduledBy ?? undefined };
    try {
      const singleton = singletonConfigForDraft(draft.entity, draft.key);
      if (singleton) {
        await publishSingleton(singleton, null, context);
      } else if (isCollection(draft.entity)) {
        await applyDraftAndPublish(draft.entity, draft.key, context);
      } else {
        logger.warn({ entity: draft.entity }, 'a scheduled draft names an unknown kind of record');
        continue;
      }
      published += 1;
    } catch (error) {
      logger.error(
        { err: error, entity: draft.entity, key: draft.key },
        'a scheduled publish failed; it will be retried'
      );
    }
  }

  if (published > 0) logger.info({ published }, 'published scheduled drafts');
  return published;
}

/** `unref` so the timer never holds the process open on shutdown. */
export function startScheduledPublishing(intervalMs = 60_000): NodeJS.Timeout {
  const run = (): void => {
    void publishDueDrafts().catch((error: unknown) => {
      logger.error({ err: error }, 'the scheduled publishing run failed');
    });
  };

  setTimeout(run, 5_000).unref();
  const timer = setInterval(run, intervalMs);
  timer.unref();
  return timer;
}
