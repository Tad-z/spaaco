import type { Types } from 'mongoose';

/** A subject posts can be tagged with, beside the practice areas (ADR-155). */
export interface ITopic {
  _id: Types.ObjectId;
  name: string;
  /** Made from the name; the public `?topic=` filter uses it. */
  slug: string;
  order: number;
  createdBy?: Types.ObjectId | null;
}
