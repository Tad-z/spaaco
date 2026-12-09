import type { Types } from 'mongoose';

/**
 * Unpublished changes to something live on the site (ADR-075).
 *
 * One collection for every kind of record, keyed by what it is a draft of:
 * `entity` names the kind (`page`, `settings`, `legalPage`, or a content
 * collection such as `insights`) and `key` the record (a page key, `site`, a
 * legal key, or a content id). Keeping drafts apart from the models means no
 * model changes shape, and the scheduler has one place to look.
 */
export interface IDraft {
  entity: string;
  key: string;
  /**
   * The changes, in the editable shape a write accepts. A page, settings or
   * legal draft holds the whole document; a content draft holds only the
   * fields changed since the live version, merged across saves.
   */
  data: Record<string, unknown>;
  /** Continues the live record's revision, so `If-Match` keeps one counter. */
  revision: number;
  savedBy?: Types.ObjectId | null;
  savedAt: Date;
  /** When it goes live by itself; null when it is not scheduled. */
  scheduledFor?: Date | null;
  scheduledBy?: Types.ObjectId | null;
  /** The note to record in the version history when it goes live (ADR-076). */
  note?: string | null;
  createdAt: Date;
  updatedAt: Date;
}
