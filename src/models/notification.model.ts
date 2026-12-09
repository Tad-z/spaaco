import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { INotification } from '../interfaces/notification.interface.js';
import { NOTIFICATION_TYPES } from '../constants/enums.js';
import { NOTIFICATIONS } from '../config/constants.js';

/**
 * The admin bell (ADR-081). One record per recipient, so reading one is a
 * per-user state, and a TTL index forgets them after `NOTIFICATIONS.ttlDays`.
 */
const notificationSchema = new Schema<INotification>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true, enum: NOTIFICATION_TYPES.values },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, default: null, trim: true, maxlength: 400 },
    link: { type: String, default: null, trim: true, maxlength: 400 },
    readAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' }
);

// The bell's query: one user's newest first, and the unread count beside it.
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, readAt: 1 });
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: NOTIFICATIONS.ttlDays * 24 * 60 * 60 }
);

export const Notification: Model<INotification> = model<INotification>(
  'Notification',
  notificationSchema
);
