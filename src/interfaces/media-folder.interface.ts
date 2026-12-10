import type { Types } from 'mongoose';

/**
 * A folder in the media library (ADR-096). Folders nest through `parent`
 * ("Events → 18th Annual Business Luncheon"); a file sits in at most one.
 */
export interface IMediaFolder {
  _id: Types.ObjectId;
  name: string;
  parent: Types.ObjectId | null;
  createdBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}
