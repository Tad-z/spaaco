import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IUser } from '../interfaces/user.interface.js';
import { notificationPreferencesSchema } from './schemas/notification.schemas.js';
import { PERMISSIONS, ROLE_KEY_PATTERN } from '../constants/permissions.js';

const userSchema = new Schema<IUser>(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 40,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Not unique and not required: it is a notification address the holder
    // sets, not the credential, and two roles may legitimately share an inbox.
    email: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
    // select: false, so a stray query cannot pull the hash into a payload.
    // Null while an invitation is pending (ADR-080).
    passwordHash: { type: String, default: null, select: false },
    // The last five hashes, newest first, so a reset cannot reuse one.
    passwordHistory: { type: [String], default: [], select: false },
    invitePending: { type: Boolean, default: false },
    // A one-time password must be replaced at first sign-in (ADR-161).
    mustChangePassword: { type: Boolean, default: false },
    // Two-step verification (ADR-080). Secrets are AES-GCM encrypted with
    // ENCRYPTION_KEY; backup codes are keyed hashes, each usable once.
    twoFactorEnabled: { type: Boolean, default: false },
    totpSecret: { type: String, default: null, select: false },
    totpPendingSecret: { type: String, default: null, select: false },
    totpLastStep: { type: Number, default: 0, select: false },
    backupCodes: {
      type: [
        {
          _id: false,
          hash: { type: String, required: true },
          usedAt: { type: Date, default: null },
        },
      ],
      default: [],
      select: false,
    },
    // A trusted-device cookie issued before this is refused.
    devicesRevokedAt: { type: Date, default: null },
    deactivatedAt: { type: Date, default: null },
    // One built-in or custom role key (ADR-079, ADR-131); the service checks
    // a custom key exists, since a schema cannot see the roles collection.
    role: { type: String, match: ROLE_KEY_PATTERN, required: true },
    // The IT manager's pick for this person (ADR-148); absent means the role's.
    permissions: { type: [String], enum: PERMISSIONS.values, default: undefined },
    // The People profile this account belongs to (ADR-079).
    person: { type: Schema.Types.ObjectId, ref: 'Person', default: null },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    credentialsChangedAt: { type: Date, default: null },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    // "Notify me about": bell and email per kind of alert (ADR-081).
    notificationPreferences: { type: notificationPreferencesSchema, default: () => ({}) },
  },
  { timestamps: true, strict: 'throw' }
);

userSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    const {
      _id,
      __v,
      passwordHash,
      passwordHistory,
      totpSecret,
      totpPendingSecret,
      backupCodes,
      ...rest
    } = ret;
    return { ...rest, id: _id.toHexString() };
  },
});

userSchema.index({ person: 1 });

export const User: Model<IUser> = model<IUser>('User', userSchema);
