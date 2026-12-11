import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  getPreferences,
  getRouting,
  listNotifications,
  markAllRead,
  markRead,
  savePreferences,
  saveRouting,
} from '../../services/notification-inbox.service.js';
import {
  toNotification,
  toNotificationPreferences,
  toSettingsNotifications,
} from '../../serializers/notification.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readBody, readParams, readQuery } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  listNotificationsQuery,
  notificationPreferencesBody,
  settingsNotifications,
} from '../../validators/notification.validator.js';

/** requireAuth guarantees this, but the type does not, so it is checked once. */
const callerId = (req: Request): Types.ObjectId => {
  if (!req.user) throw new UnauthenticatedError();
  return req.user.id;
};

export async function listNotificationsHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listNotificationsQuery);
  const { items, total, unreadCount } = await listNotifications(callerId(req), query);

  res.json({
    data: items.map(toNotification),
    meta: { ...toMeta(query.page, query.pageSize, total), unreadCount },
  });
}

export async function readNotificationHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  res.json({ data: toNotification(await markRead(callerId(req), id)) });
}

export async function readAllNotificationsHandler(req: Request, res: Response): Promise<void> {
  res.json({ data: { updated: await markAllRead(callerId(req)) } });
}

export async function getPreferencesHandler(req: Request, res: Response): Promise<void> {
  res.json({ data: toNotificationPreferences(await getPreferences(callerId(req))) });
}

export async function savePreferencesHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, notificationPreferencesBody);
  res.json({ data: toNotificationPreferences(await savePreferences(callerId(req), body)) });
}

export async function getRoutingHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: toSettingsNotifications(await getRouting()) });
}

export async function saveRoutingHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, settingsNotifications);
  res.json({ data: toSettingsNotifications(await saveRouting(body, callerId(req))) });
}
