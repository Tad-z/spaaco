import { Router } from 'express';
import {
  erasePersonalDataHandler,
  exportContentHandler,
  exportPersonalDataHandler,
  findPersonalDataHandler,
  getPrivacyHandler,
  listIntegrationsHandler,
  listPrivacyRequestsHandler,
  testMailboxHandler,
  updateRetentionHandler,
} from '../../controllers/admin/privacy.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import {
  listPrivacyRequestsQuery,
  privacyQueryBody,
  privacyRetentionBody,
} from '../../validators/privacy.validator.js';

/**
 * Site settings' Privacy and data, Export and backup, and Integrations (T1, T4,
 * T5; ADR-144): `users_roles_settings`, like the rest of the site's admin.
 */
export const adminPrivacyRoutes: Router = Router();

const guarded = [noStore, requireAuth(), requirePermission('users_roles_settings')] as const;

adminPrivacyRoutes.get('/privacy', ...guarded, getPrivacyHandler);

adminPrivacyRoutes.put(
  '/privacy/retention',
  ...guarded,
  validate({ body: privacyRetentionBody }),
  updateRetentionHandler
);

adminPrivacyRoutes.post(
  '/privacy/search',
  ...guarded,
  validate({ body: privacyQueryBody }),
  findPersonalDataHandler
);

adminPrivacyRoutes.post(
  '/privacy/export',
  ...guarded,
  validate({ body: privacyQueryBody }),
  exportPersonalDataHandler
);

adminPrivacyRoutes.post(
  '/privacy/erase',
  ...guarded,
  validate({ body: privacyQueryBody }),
  erasePersonalDataHandler
);

adminPrivacyRoutes.get(
  '/privacy/requests',
  ...guarded,
  validate({ query: listPrivacyRequestsQuery }),
  listPrivacyRequestsHandler
);

adminPrivacyRoutes.get('/export', ...guarded, exportContentHandler);

adminPrivacyRoutes.get('/integrations', ...guarded, listIntegrationsHandler);

// While email is off: the invite and reset links it would have sent (ADR-146).
adminPrivacyRoutes.get('/test-mailbox', ...guarded, testMailboxHandler);
