import type { Types } from 'mongoose';
import type { MessageStatus } from '../types/api.js';
import type { IConsent } from './enquiry.interface.js';

/** A reply sent from the admin, kept with the message (M1, ADR-141). */
export interface IMessageReply {
  _id?: Types.ObjectId;
  text: string;
  /** The address it was sent from: the office's, or the default sender. */
  from: string;
  by?: Types.ObjectId | null;
  byName?: string | null;
  at: Date;
}

/** A hand-over to another office (M2, ADR-141). */
export interface IMessageForward {
  _id?: Types.ObjectId;
  office: Types.ObjectId;
  note?: string | null;
  toldSender: boolean;
  by?: Types.ObjectId | null;
  byName?: string | null;
  at: Date;
}

/** A "Message the firm" submission. Personal data throughout. */
export interface IMessage {
  reference: string;
  fullName: string;
  email: string;
  phone?: string | null;
  subject?: string | null;
  message: string;
  /** Where on the site it was sent from, e.g. "/practice-areas/ · FAQ block". */
  sentFrom?: string | null;
  consent: IConsent;
  status: MessageStatus;
  /** The office handling it: Lagos until forwarded. */
  office?: Types.ObjectId | null;
  /** Absent on messages saved before ADR-141. */
  replies?: IMessageReply[];
  forwards?: IMessageForward[];
  assignedTo?: Types.ObjectId | null;
  ipHash: string;
  userAgent?: string | null;
  createdAt: Date;
  updatedAt: Date;
}
