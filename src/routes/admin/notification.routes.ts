import { Router } from 'express';
import {
  getPreferencesHandler,
  listNotificationsHandler,
  readAllNotificationsHandler,
  readNotificationHandler,
  savePreferencesHandler,
} from '../../controllers/admin/notification.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requireRole } from '../../middlewares/require-role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  listNotificationsQuery,
  notificationPreferencesBody,
} from '../../validators/notification.validator.js';
import { USER_ROLES } from '../../constants/enums.js';

/**
 * The bell and "Notify me about" (ADR-081). Every user has their own, so
 * every role is listed; the services scope each query to the caller.
 */
export const adminNotificationRoutes: Router = Router();

const anyRole = [noStore, requireAuth(), requireRole(...USER_ROLES.values)] as const;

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
