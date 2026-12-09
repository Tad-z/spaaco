import { z } from 'zod';

/**
 * `POST …/publish` (ADR-075). No body, `at: null` or a time already past
 * publishes now; a future time schedules it.
 */
export const publishBody = z
  .object({
    at: z.string().datetime({ offset: true }).nullable().optional(),
    // What changed, for the version history (ADR-076).
    note: z.string().trim().max(200).nullable().optional(),
  })
  .strict()
  .default({});

export type PublishBody = z.infer<typeof publishBody>;

/** The change note, or null when none was given. */
export const publishNote = (body: PublishBody): string | null =>
  body.note === undefined || body.note === null || body.note === '' ? null : body.note;

/** The time to publish at, or null for now. */
export const publishTime = (body: PublishBody): Date | null =>
  body.at === undefined || body.at === null ? null : new Date(body.at);
