import type { Types } from 'mongoose';
import type { IContentFields } from './common.interface.js';
import type { EmploymentType, WorkMode } from '../types/api.js';
import type { JOB_APPLY_BY } from '../constants/enums.js';

/** An open vacancy. */
export interface IJob extends IContentFields {
  title: string;
  practiceArea?: Types.ObjectId | null;
  /** Sanitised HTML. */
  description: string;
  /** Sanitised HTML: what the firm is looking for (ADR-088). */
  requirements?: string | null;
  experience?: string | null;
  employmentType: EmploymentType;
  workMode: WorkMode;
  office?: Types.ObjectId | null;
  /** With `autoClose`, hidden from the public API after 23:59 WAT on this date. */
  closingDate?: Date | null;
  autoClose?: boolean;
  isOpen: boolean;
  applyBy?: (typeof JOB_APPLY_BY)[number];
  applyEmail?: string | null;
  applySubject?: string | null;
  applyUrl?: string | null;
}
