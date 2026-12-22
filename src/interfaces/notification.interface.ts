import type { Types } from 'mongoose';
import type { NotificationType } from '../types/api.js';
import type { NotificationPreference } from '../constants/enums.js';

/**
 * One item in an admin user's bell (ADR-081).
 *
 * `title` and `body` never carry a submitter's personal data: they name the
 * reference, the kind of item and, at most, an office. `link` is a dashboard
 * path, resolved against the dashboard's address only in emails.
 */
export interface INotification {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  type: NotificationType;
  title: string;
  body?: string | null;
  link?: string | null;
  readAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** My account's "Notify me about": on or off for each of four kinds (ADR-131). */
export type INotificationPreferences = Record<NotificationPreference, boolean>;

/** Who is told, and how (Site settings → Notifications). */
export interface INotificationRoute {
  users: Types.ObjectId[];
  emails: string[];
  channels: { email: boolean; bell: boolean; sms: boolean };
}

export interface IOfficeNotificationRoute extends INotificationRoute {
  office: Types.ObjectId;
}

export interface ISettingsNotifications {
  enquiriesByOffice: IOfficeNotificationRoute[];
  messages: INotificationRoute;
  reviews: INotificationRoute;
  unansweredAi: INotificationRoute;
}
