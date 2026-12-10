import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IBookingLawyer } from '../interfaces/booking.interface.js';
import { MEETING_MODES, TIME_OFF_TYPES, WEEKDAYS } from '../constants/enums.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A bookable lawyer: a People profile plus hours and time off (ADR-111). */
const bookingLawyerSchema = new Schema<IBookingLawyer>(
  {
    person: { type: Schema.Types.ObjectId, ref: 'Person', required: true, unique: true },
    office: { type: Schema.Types.ObjectId, ref: 'Office', default: null },
    meetingModes: { type: [{ type: String, enum: MEETING_MODES.values }], default: ['teams'] },
    weeklyHours: {
      type: [
        new Schema(
          {
            day: { type: String, required: true, enum: WEEKDAYS.values },
            start: { type: String, required: true, match: TIME },
            end: { type: String, required: true, match: TIME },
          },
          { _id: false, strict: 'throw' }
        ),
      ],
      default: [],
    },
    bookable: { type: Boolean, default: true, index: true },
    timeOff: {
      type: [
        new Schema(
          {
            from: { type: String, required: true, match: DATE },
            to: { type: String, required: true, match: DATE },
            type: { type: String, required: true, enum: TIME_OFF_TYPES.values },
          },
          { strict: 'throw' }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true, strict: 'throw' }
);

export const BookingLawyer: Model<IBookingLawyer> = model<IBookingLawyer>(
  'BookingLawyer',
  bookingLawyerSchema
);
