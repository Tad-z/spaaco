import { Router } from 'express';
import {
  deleteSubscriberHandler,
  exportSubscribersHandler,
  listSubscribersHandler,
} from '../../controllers/admin/newsletter.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  exportNewsletterSubscribersQuery,
  listNewsletterSubscribersQuery,
  removeNewsletterSubscriberBody,
} from '../../validators/newsletter.validator.js';

/**
 * The mailing list belongs with the firm's other outward contact (ADR-065):
 * `bookings_messages` (ADR-079).
 */
export const adminNewsletterRoutes: Router = Router();

const guarded = [noStore, requireAuth(), requirePermission('bookings_messages')] as const;

adminNewsletterRoutes.get(
  '/newsletter/subscribers',
  ...guarded,
  validate({ query: listNewsletterSubscribersQuery }),
  listSubscribersHandler
);

adminNewsletterRoutes.get(
  '/newsletter/subscribers/export',
  ...guarded,
  validate({ query: exportNewsletterSubscribersQuery }),
  exportSubscribersHandler
);

adminNewsletterRoutes.delete(
  '/newsletter/subscribers/:id',
  ...guarded,
  validate({ params: idParams, body: removeNewsletterSubscriberBody }),
  deleteSubscriberHandler
);
