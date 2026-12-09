import { Router } from 'express';
import {
  getPreferencesHandler,
  listNotificationsHandler,
  readAllNotificationsHandler,
  readNotificationHandler,
  savePreferencesHandler,
} from '../../controllers/admin/notification.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { allowSignedIn } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  listNotificationsQuery,
  notificationPreferencesBody,
} from '../../validators/notification.validator.js';

/**
 * The bell and "Notify me about" (ADR-081). Every user has their own, so
 * any signed-in account may call these; the services scope each query to
 * the caller.
 */
export const adminNotificationRoutes: Router = Router();

const anyRole = [noStore, requireAuth(), allowSignedIn()] as const;

adminNotificationRoutes.get(
  '/notifications',
  ...anyRole,
  validate({ query: listNotificationsQuery }),
  listNotificationsHandler
);
adminNotificationRoutes.post('/notifications/read-all', ...anyRole, readAllNotificationsHandler);
adminNotificationRoutes.post(
  '/notifications/:id/read',
  ...anyRole,
  validate({ params: idParams }),
  readNotificationHandler
);
adminNotificationRoutes.get('/me/notification-preferences', ...anyRole, getPreferencesHandler);
adminNotificationRoutes.put(
  '/me/notification-preferences',
  ...anyRole,
  validate({ body: notificationPreferencesBody }),
  savePreferencesHandler
);
