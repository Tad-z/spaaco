import type { Types } from 'mongoose';
import type { IContentFields } from './common.interface.js';

/** An organisation the firm works with on Responsible Business stories (ADR-121). */
export interface IPartner extends IContentFields {
  name: string;
  logo?: Types.ObjectId | null;
  website?: string | null;
  description?: string | null;
}
