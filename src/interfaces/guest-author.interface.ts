import type { Types } from 'mongoose';

/**
 * A byline for someone without a profile page (ADR-087). Insights carry the
 * byline as `authorName` (or a co-author's `name`), so the posts a guest has
 * are the posts that name them.
 */
export interface IGuestAuthor {
  _id: Types.ObjectId;
  name: string;
  organisation?: string | null;
  photo?: Types.ObjectId | null;
  /** The profile their posts moved to, once they joined the firm. */
  person?: Types.ObjectId | null;
  createdBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}
