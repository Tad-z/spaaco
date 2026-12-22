import { Router } from 'express';
import {
  deletePageSectionHandler,
  discardAdminLegalPageDraftHandler,
  discardAdminPageDraftHandler,
  discardAdminSettingsDraftHandler,
  publishAdminLegalPageHandler,
  publishAdminPageHandler,
  publishAdminSettingsHandler,
  getAdminLegalPageHandler,
  getAdminPageHandler,
  getAdminSettingsHandler,
  patchAdminPageHandler,
  patchAdminSettingsHandler,
  replaceAdminLegalPageHandler,
  replaceAdminPageHandler,
  replaceAdminSettingsHandler,
} from '../../controllers/admin/singleton.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import {
  requirePagePermission,
  requirePermission,
} from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { ifMatch } from '../../middlewares/if-match.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { pageKeyParams, pageSectionParams } from '../../validators/page.validator.js';
import { legalKeyParams } from '../../validators/legal-page.validator.js';
import { patchBody, replaceBody } from '../../validators/singleton.validator.js';
import { publishBody } from '../../validators/publish.validator.js';

/**
 * Pages, settings and legal pages, under `/admin/pages/:key`, `/admin/settings`
 * and `/admin/legal/:key`.
 *
 * Reads and saves need `edit_pages`; publishing (now or at a time) and
 * discarding a draft need `publish_pages` (ADR-079). A page's schedule is
 * changed by publishing again; no screen cancels one (ADR-132). The Careers
 * page also opens with `careers`, and site settings, with the shared blocks
 * stored in them, are `users_roles_settings` only (ADR-147).
 */
export const adminSingletonRoutes: Router = Router();

// Per route, never `router.use`: these share the `/admin` mount with the other
// admin routers, so a path-less guard would apply to all of them.
const guards = [noStore, requireAuth(), requirePermission('edit_pages')] as const;
const publishGuards = [noStore, requireAuth(), requirePermission('publish_pages')] as const;
const pageGuards = [noStore, requireAuth(), requirePagePermission('edit')] as const;
const pagePublishGuards = [noStore, requireAuth(), requirePagePermission('publish')] as const;
const settingsGuards = [noStore, requireAuth(), requirePermission('users_roles_settings')] as const;

adminSingletonRoutes.get(
  '/pages/:key',
  ...pageGuards,
  validate({ params: pageKeyParams }),
  getAdminPageHandler
);

adminSingletonRoutes.put(
  '/pages/:key',
  ...pageGuards,
  ifMatch,
  validate({ params: pageKeyParams, body: replaceBody }),
  replaceAdminPageHandler
);

adminSingletonRoutes.patch(
  '/pages/:key',
  ...pageGuards,
  ifMatch,
  validate({ params: pageKeyParams, body: patchBody }),
  patchAdminPageHandler
);

adminSingletonRoutes.get('/settings', ...settingsGuards, getAdminSettingsHandler);

adminSingletonRoutes.put(
  '/settings',
  ...settingsGuards,
  ifMatch,
  validate({ body: replaceBody }),
  replaceAdminSettingsHandler
);

adminSingletonRoutes.patch(
  '/settings',
  ...settingsGuards,
  ifMatch,
  validate({ body: patchBody }),
  patchAdminSettingsHandler
);

// Legal pages: GET and PUT only. The keys are fixed, and `status` in the PUT
// body is how one is published or withdrawn (ADR-057).
adminSingletonRoutes.get(
  '/legal/:key',
  ...guards,
  validate({ params: legalKeyParams }),
  getAdminLegalPageHandler
);

adminSingletonRoutes.put(
  '/legal/:key',
  ...guards,
  ifMatch,
  validate({ params: legalKeyParams, body: replaceBody }),
  replaceAdminLegalPageHandler
);

// Drafts and schedules (ADR-075). Static paths before `:key` ones is not a
// concern here: each sits under its own fixed prefix.
adminSingletonRoutes.post(
  '/pages/:key/publish',
  ...pagePublishGuards,
  validate({ params: pageKeyParams, body: publishBody }),
  publishAdminPageHandler
);
adminSingletonRoutes.delete(
  '/pages/:key/draft',
  ...pagePublishGuards,
  validate({ params: pageKeyParams }),
  discardAdminPageDraftHandler
);

adminSingletonRoutes.post(
  '/settings/publish',
  ...settingsGuards,
  validate({ body: publishBody }),
  publishAdminSettingsHandler
);
adminSingletonRoutes.delete('/settings/draft', ...settingsGuards, discardAdminSettingsDraftHandler);

adminSingletonRoutes.post(
  '/legal/:key/publish',
  ...publishGuards,
  validate({ params: legalKeyParams, body: publishBody }),
  publishAdminLegalPageHandler
);
adminSingletonRoutes.delete(
  '/legal/:key/draft',
  ...publishGuards,
  validate({ params: legalKeyParams }),
  discardAdminLegalPageDraftHandler
);

// "Delete section" (ADR-078).
adminSingletonRoutes.delete(
  '/pages/:key/sections/:section',
  ...pageGuards,
  validate({ params: pageSectionParams }),
  deletePageSectionHandler
);
