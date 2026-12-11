import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IPrivacySettings } from '../interfaces/privacy-request.interface.js';

/**
 * T5's retention periods (ADR-144). Absent until first saved; the service
 * answers the `RETENTION_ENQUIRY_DAYS` default until then.
 */
const privacySettingsSchema = new Schema<IPrivacySettings>(
  {
    key: { type: String, required: true, unique: true, enum: ['privacy'], default: 'privacy' },
    bookingsNotEngagedDays: { type: Number, required: true, min: 30, max: 3650 },
    messagesDays: { type: Number, required: true, min: 30, max: 3650 },
  },
  { timestamps: true, strict: 'throw' }
);

export const PrivacySettings: Model<IPrivacySettings> = model<IPrivacySettings>(
  'PrivacySettings',
  privacySettingsSchema
);
