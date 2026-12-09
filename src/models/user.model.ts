import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IUser } from '../interfaces/user.interface.js';
import { notificationPreferencesSchema } from './schemas/notification.schemas.js';
import { ROLE_KEY_PATTERN } from '../constants/permissions.js';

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
    passwordHash: { type: String, required: true, select: false },
    roles: {
      // Built-in or custom role keys (ADR-079); the service checks a custom
      // key exists, since a schema cannot see the roles collection.
      type: [{ type: String, match: ROLE_KEY_PATTERN }],
      required: true,
      validate: {
        validator: (value: string[]): boolean => value.length > 0,
        message: 'a user needs at least one role',
      },
    },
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
    const { _id, __v, passwordHash, ...rest } = ret;
    return { ...rest, id: _id.toHexString() };
  },
});

userSchema.index({ person: 1 });

export const User: Model<IUser> = model<IUser>('User', userSchema);
