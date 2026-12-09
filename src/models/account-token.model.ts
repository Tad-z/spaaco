import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IAccountToken } from '../interfaces/account-token.interface.js';

const accountTokenSchema = new Schema<IAccountToken>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: {
      type: String,
      required: true,
      enum: ['invite', 'password_reset', 'login_challenge'],
    },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    keepSignedIn: { type: Boolean, default: false },
  },
  { timestamps: true, strict: 'throw' }
);

// Expired tokens remove themselves, used or not.
accountTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AccountToken: Model<IAccountToken> = model<IAccountToken>(
  'AccountToken',
  accountTokenSchema
);
