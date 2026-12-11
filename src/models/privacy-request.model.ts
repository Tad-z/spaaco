import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IPrivacyRequest } from '../interfaces/privacy-request.interface.js';
import { PRIVACY_REQUEST_KINDS } from '../constants/enums.js';

/** The privacy requests log (ADR-142): no personal data, kept indefinitely. */
const privacyRequestSchema = new Schema<IPrivacyRequest>(
  {
    kind: { type: String, required: true, enum: PRIVACY_REQUEST_KINDS },
    note: { type: String, default: null, trim: true, maxlength: 1000 },
    records: {
      type: new Schema(
        {
          bookings: { type: Number, required: true, min: 0 },
          messages: { type: Number, required: true, min: 0 },
          enquiries: { type: Number, required: true, min: 0 },
          subscribers: { type: Number, required: true, min: 0 },
        },
        { _id: false, strict: 'throw' }
      ),
      required: true,
    },
    emailHash: { type: String, default: null, maxlength: 64 },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, default: null, maxlength: 120 },
  },
  { timestamps: true, strict: 'throw' }
);

privacyRequestSchema.index({ createdAt: -1 });
privacyRequestSchema.index(
  { emailHash: 1 },
  { partialFilterExpression: { emailHash: { $type: 'string' } } }
);

export const PrivacyRequest: Model<IPrivacyRequest> = model<IPrivacyRequest>(
  'PrivacyRequest',
  privacyRequestSchema
);
