import { Schema } from 'mongoose';
import { NOTIFICATION_PREFERENCES } from '../../constants/enums.js';
import type {
  INotificationRoute,
  IOfficeNotificationRoute,
  ISettingsNotifications,
} from '../../interfaces/notification.interface.js';

/**
 * Notification routing in settings, and a user's own choices (ADR-081, ADR-131).
 * `_id: false`: values owned by their parent, as in `common.schemas.ts`.
 */

const subSchema = { _id: false, versionKey: false } as const;

const routeFields = {
  users: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
  emails: { type: [{ type: String, trim: true, lowercase: true, maxlength: 254 }], default: [] },
  channels: {
    email: { type: Boolean, default: true },
    bell: { type: Boolean, default: true },
    // Stored so the setting round-trips; nothing is sent by SMS yet (ADR-074).
    sms: { type: Boolean, default: false },
  },
};

export const notificationRouteSchema = new Schema<INotificationRoute>(routeFields, subSchema);

export const officeNotificationRouteSchema = new Schema<IOfficeNotificationRoute>(
  { office: { type: Schema.Types.ObjectId, ref: 'Office', required: true }, ...routeFields },
  subSchema
);

const emptyRoute = (): Record<string, unknown> => ({});

export const settingsNotificationsSchema = new Schema<ISettingsNotifications>(
  {
    enquiriesByOffice: { type: [officeNotificationRouteSchema], default: [] },
    messages: { type: notificationRouteSchema, default: emptyRoute },
    reviews: { type: notificationRouteSchema, default: emptyRoute },
    unansweredAi: { type: notificationRouteSchema, default: emptyRoute },
  },
  subSchema
);

/** My account's four ticks, each on until the user turns it off (ADR-131). */
export const notificationPreferencesSchema = new Schema(
  Object.fromEntries(
    NOTIFICATION_PREFERENCES.map((type) => [type, { type: Boolean, default: true }])
  ),
  subSchema
);
