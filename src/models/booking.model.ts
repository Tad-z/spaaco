import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IBooking } from '../interfaces/booking.interface.js';
import { BOOKING_STATUSES, MEETING_MODES } from '../constants/enums.js';
import { config } from '../config/env.js';
import { consentSchema } from './schemas/consent.schema.js';

/**
 * Discuss a Mandate bookings (ADR-112). Personal data: see
 * `.claude/rules/submissions.md`. Kept for the enquiry retention period, by a
 * TTL index like enquiries.
 */
const bookingSchema = new Schema<IBooking>(
  {
    reference: { type: String, required: true, unique: true, uppercase: true, maxlength: 20 },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    organization: { type: String, default: null, trim: true, maxlength: 160 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, default: null, trim: true, maxlength: 20 },
    summary: { type: String, required: true, trim: true, maxlength: 2000 },
    consent: { type: consentSchema, required: true },
    ipHash: { type: String, required: true, maxlength: 64 },
    userAgent: { type: String, default: null, maxlength: 400 },
    lawyer: { type: Schema.Types.ObjectId, ref: 'BookingLawyer', required: true },
    office: { type: Schema.Types.ObjectId, ref: 'Office', default: null },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    durationMinutes: { type: Number, required: true, min: 5, max: 240 },
    mode: { type: String, required: true, enum: MEETING_MODES.values },
    status: { type: String, required: true, enum: BOOKING_STATUSES.values, default: 'new' },
    holdsSlot: { type: Boolean, required: true, default: true },
    conflictNote: { type: String, default: null, maxlength: 1000 },
    matter: {
      type: new Schema(
        {
          name: { type: String, default: null, maxlength: 200 },
          practiceArea: { type: Schema.Types.ObjectId, ref: 'PracticeArea', default: null },
          lead: { type: Schema.Types.ObjectId, ref: 'Person', default: null },
        },
        { _id: false, strict: 'throw' }
      ),
      default: null,
    },
    remind: { type: Boolean, default: true },
    reminderSentAt: { type: Date, default: null },
    notes: {
      type: [
        new Schema(
          {
            text: { type: String, required: true, maxlength: 2000 },
            by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
            byName: { type: String, default: null, maxlength: 120 },
            at: { type: Date, required: true },
          },
          { strict: 'throw' }
        ),
      ],
      default: [],
    },
    history: {
      type: [
        new Schema(
          {
            at: { type: Date, required: true },
            action: { type: String, required: true, maxlength: 40 },
            text: { type: String, required: true, maxlength: 500 },
            byName: { type: String, default: null, maxlength: 120 },
          },
          { _id: false, strict: 'throw' }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true, strict: 'throw' }
);

bookingSchema.index({ startsAt: 1 });
bookingSchema.index({ status: 1, startsAt: 1 });
// Two live bookings can never hold the same lawyer's slot, however close
// together they arrive: the second insert fails here (ADR-112).
bookingSchema.index(
  { lawyer: 1, startsAt: 1 },
  { unique: true, partialFilterExpression: { holdsSlot: true } }
);
bookingSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: config.RETENTION_ENQUIRY_DAYS * 24 * 60 * 60 }
);

export const Booking: Model<IBooking> = model<IBooking>('Booking', bookingSchema);
