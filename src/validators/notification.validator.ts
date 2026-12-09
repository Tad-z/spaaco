import { z } from 'zod';
import { NOTIFICATION_TYPES } from '../constants/enums.js';
import { NOTIFICATIONS } from '../config/constants.js';
import { objectId, pagination } from './common.validator.js';
import type { NotificationType } from '../types/api.js';

/**
 * The bell, a user's own choices, and the routing section of settings
 * (ADR-081). Strict throughout, like settings: a misspelled key that did
 * nothing would be a notification the firm believes it set up.
 */

const channels = z.object({ email: z.boolean(), bell: z.boolean(), sms: z.boolean() }).strict();

const routeFields = {
  users: z.array(objectId).max(NOTIFICATIONS.maxRecipients),
  emails: z
    .array(z.string().trim().toLowerCase().email().max(254))
    .max(NOTIFICATIONS.maxRecipients),
  channels,
};

export const notificationRoute = z.object(routeFields).strict();

export const settingsNotifications = z
  .object({
    bookingsByOffice: z
      .array(z.object({ office: objectId, ...routeFields }).strict())
      .max(20)
      .superRefine((entries, ctx) => {
        const seen = new Set<string>();
        entries.forEach((entry, index) => {
          if (seen.has(entry.office)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [index, 'office'],
              message: 'each office appears at most once',
            });
          }
          seen.add(entry.office);
        });
      }),
    messages: notificationRoute,
    reviews: notificationRoute,
    unansweredAi: notificationRoute,
  })
  .strict();

const channelChoice = z.object({ bell: z.boolean(), email: z.boolean() }).strict();

export const notificationPreferencesBody = z
  .object(
    Object.fromEntries(NOTIFICATION_TYPES.values.map((type) => [type, channelChoice])) as Record<
      NotificationType,
      typeof channelChoice
    >
  )
  .strict();

export const listNotificationsQuery = pagination.extend({
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});

export type NotificationPreferencesBody = z.infer<typeof notificationPreferencesBody>;
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuery>;
