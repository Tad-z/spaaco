import type { Types } from 'mongoose';
import type { PRIVACY_REQUEST_KINDS } from '../constants/enums.js';

export type PrivacyRequestKind = (typeof PRIVACY_REQUEST_KINDS)[number];

/** Records found or erased, per place. Counts only. */
export interface IPrivacyRecordCounts {
  bookings: number;
  messages: number;
  enquiries: number;
  subscribers: number;
}

/**
 * A data request handled under the NDPA (N2, T5; ADR-142, ADR-143). Holds no
 * personal data: no name, email or phone, only what was done and how much.
 */
export interface IPrivacyRequest {
  kind: PrivacyRequestKind;
  /** What the person asked for, as the firm typed it (N2's "Request note"). */
  note?: string | null;
  records: IPrivacyRecordCounts;
  /**
   * A removed subscriber's one-way fingerprint, so the address is never added
   * back (N2). Null for every other kind.
   */
  emailHash?: string | null;
  by?: Types.ObjectId | null;
  byName?: string | null;
  createdAt: Date;
  updatedAt: Date;
}
