import type { Types } from 'mongoose';

/**
 * Something deleted, kept for 30 days so it can be restored (ADR-077).
 *
 * `entity` names what it was: a content collection (`insights`), `media`, or
 * `pageSection`. `originalId` is the id it gets back on restore, or
 * `<page key>:<section>` for a page section.
 */
export interface ITrash {
  entity: string;
  originalId: string;
  label: string;
  /**
   * What is needed to put it back: `{ document, draft }` for a content item
   * (the raw stored document, with BSON types intact, and its draft or null),
   * `{ document }` for a media record, `{ key, section, value }` for a page
   * section.
   */
  data: Record<string, unknown>;
  deletedBy?: Types.ObjectId | null;
  deletedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
