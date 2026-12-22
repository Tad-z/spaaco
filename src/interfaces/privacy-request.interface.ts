import type { Types } from 'mongoose';
import type { PRIVACY_REQUEST_KINDS } from '../constants/enums.js';
import type { IConsent } from './enquiry.interface.js';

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

/** T5's retention periods (ADR-144). One document, `key: 'privacy'`. */
export interface IPrivacySettings {
  key: 'privacy';
  bookingsNotEngagedDays: number;
  messagesDays: number;
}

/** What the privacy service hands the serializers (ADR-144). */

export interface PrivacyOverviewSource {
  readonly retention: { bookingsNotEngagedDays: number; messagesDays: number };
  readonly consentLog: { days: number; bookings: number; subscribers: number };
}

export interface FoundBooking {
  _id: Types.ObjectId;
  reference: string;
  startsAt: Date;
  consent: IConsent;
  lawyer?: {
    person?: { honorific?: string | null; firstName: string; lastName: string } | null;
  } | null;
}

export interface FoundMessage {
  _id: Types.ObjectId;
  reference: string;
  subject?: string | null;
  createdAt: Date;
}

export interface FoundEnquiry {
  _id: Types.ObjectId;
  reference: string;
  createdAt: Date;
}

export interface FoundSubscriber {
  _id: Types.ObjectId;
  status: 'subscribed' | 'unsubscribed';
  /** Absent once they unsubscribed: only a fingerprint is kept (ADR-159). */
  consent?: IConsent;
  createdAt: Date;
}

export interface FoundData {
  readonly bookings: FoundBooking[];
  readonly messages: FoundMessage[];
  readonly enquiries: FoundEnquiry[];
  readonly subscribers: FoundSubscriber[];
}

export type PrivacyRequestDoc = IPrivacyRequest & { _id: Types.ObjectId };
