import type { Types } from 'mongoose';
import type { Permission } from '../constants/permissions.js';

/**
 * A custom role (ADR-079). The six built-in roles live in
 * `constants/permissions.ts`, not here, so their grants cannot drift from the
 * design's table through a database edit.
 */
export interface IRole {
  _id: Types.ObjectId;
  /** Generated from the name on create and never changed: users hold it. */
  key: string;
  name: string;
  permissions: Permission[];
  createdAt: Date;
  updatedAt: Date;
}
