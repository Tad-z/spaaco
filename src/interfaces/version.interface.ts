import type { Types } from 'mongoose';

/**
 * One publish of an editable record (ADR-076).
 *
 * Keyed like a draft: `entity` names the kind (`page`, `settings`,
 * `legalPage`, or a content collection such as `insights`) and `key` the
 * record (a page key, `site`, a legal key, or a content id). `number` counts
 * that record's publishes from 1.
 */
export interface IVersion {
  entity: string;
  key: string;
  number: number;
  /**
   * The record as published, as plain JSON: the narrowed document for a
   * singleton, the stored item (ids as strings) for content.
   */
  data: Record<string, unknown>;
  publishedBy?: Types.ObjectId | null;
  publishedAt: Date;
  note?: string | null;
  createdAt: Date;
  updatedAt: Date;
}
