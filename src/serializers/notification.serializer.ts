import { NOTIFICATION_TYPES } from '../constants/enums.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import type {
  Notification,
  NotificationPreferences,
  NotificationRoute,
  OfficeNotificationRoute,
  SettingsNotifications,
} from '../types/api.js';
import type {
  INotification,
  INotificationPreferences,
} from '../interfaces/notification.interface.js';

/** The bell and the routing settings, in the shapes the contract gives them (ADR-081). */

export function toNotification(doc: INotification): Notification {
  return {
    id: doc._id.toHexString(),
    type: doc.type,
    title: doc.title,
    body: doc.body ?? null,
    link: doc.link ?? null,
    readAt: doc.readAt?.toISOString() ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

/** Every kind present, defaulting to on: older accounts have no preferences stored. */
export function toNotificationPreferences(
  stored: Partial<INotificationPreferences> | undefined
): NotificationPreferences {
  return Object.fromEntries(
    NOTIFICATION_TYPES.values.map((type) => {
      const choice = stored?.[type];
      return [type, { bell: choice?.bell ?? true, email: choice?.email ?? true }];
    })
  ) as NotificationPreferences;
}

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((item) => String(item)) : [];

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

function toRoute(value: unknown): NotificationRoute {
  const route = (toPlainJson(value ?? {}) ?? {}) as Record<string, unknown>;
  const channels = (route.channels ?? {}) as Record<string, unknown>;

  return {
    users: ids(route.users),
    emails: strings(route.emails),
    channels: {
      email: channels.email !== false,
      bell: channels.bell !== false,
      sms: channels.sms === true,
    },
  };
}

/**
 * Picked field by field, with the model's defaults, because a settings
 * document saved before ADR-081 has no `notifications` at all.
 */
export function toSettingsNotifications(value: unknown): SettingsNotifications {
  const stored = (value ?? {}) as Record<string, unknown>;
  const offices = Array.isArray(stored.bookingsByOffice) ? stored.bookingsByOffice : [];

  return {
    bookingsByOffice: offices.map((entry: unknown): OfficeNotificationRoute => ({
      office: String((entry as { office?: unknown }).office),
      ...toRoute(entry),
    })),
    messages: toRoute(stored.messages),
    reviews: toRoute(stored.reviews),
    unansweredAi: toRoute(stored.unansweredAi),
  };
}
