import type { Types } from 'mongoose';
import type { IContentFields } from './common.interface.js';

/** A pro bono matter described without naming the client (ADR-122). */
export interface IProBonoHighlight extends IContentFields {
  title: string;
  practiceArea?: Types.ObjectId | null;
  summary: string;
  beneficiary?: string | null;
  year: number;
}
