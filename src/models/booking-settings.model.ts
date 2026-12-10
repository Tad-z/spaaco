import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IBookingSettings } from '../interfaces/booking.interface.js';
import { BOOKING_EARLIEST } from '../constants/enums.js';

const templateSchema = new Schema(
  {
    subject: { type: String, required: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 5000 },
  },
  { _id: false, strict: 'throw' }
);

/**
 * Exactly one document, keyed `bookings` (ADR-111). Absent until first saved;
 * the service answers the defaults until then.
 */
const bookingSettingsSchema = new Schema<IBookingSettings>(
  {
    key: { type: String, required: true, unique: true, enum: ['bookings'], default: 'bookings' },
    meetingMinutes: { type: Number, required: true, enum: [30, 45, 60] },
    gapMinutes: { type: Number, required: true, min: 0, max: 120 },
    horizonWeeks: { type: Number, required: true, min: 1, max: 26 },
    earliest: { type: String, required: true, enum: BOOKING_EARLIEST.values },
    publicHolidays: { type: [{ type: String, match: /^\d{4}-\d{2}-\d{2}$/ }], default: [] },
    confirmationMessage: { type: String, required: true, trim: true, maxlength: 300 },
    remindDayBefore: { type: Boolean, default: true },
    attachIcs: { type: Boolean, default: true },
    replyTo: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
    emails: {
      received: { type: templateSchema, required: true },
      confirmed: { type: templateSchema, required: true },
      lawyerNew: { type: templateSchema, required: true },
      reminder: { type: templateSchema, required: true },
    },
  },
  { timestamps: true, strict: 'throw' }
);

export const BookingSettings: Model<IBookingSettings> = model<IBookingSettings>(
  'BookingSettings',
  bookingSettingsSchema
);
