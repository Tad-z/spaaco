import type { Types } from 'mongoose';

/** A category posts are filed under, listed in the Insights & News menu (ADR-092). */
export interface IInsightCategory {
  _id: Types.ObjectId;
  /** What posts and the public `category` filter use. Made from the name; never changes. */
  key: string;
  name: string;
  description?: string | null;
  /** Listed in the site menu and as a listing tab. */
  showInMenu: boolean;
  order: number;
  createdBy?: Types.ObjectId | null;
}
