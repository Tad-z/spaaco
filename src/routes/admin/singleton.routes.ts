import { Router } from 'express';
import {
  cancelAdminLegalPageScheduleHandler,
  cancelAdminPageScheduleHandler,
  cancelAdminSettingsScheduleHandler,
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
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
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
 * Reads and saves need `edit_pages`; publishing, discarding a draft and
 * cancelling a schedule need `publish_pages` (ADR-079).
 */
export const adminSingletonRoutes: Router = Router();

// Per route, never `router.use`: these share the `/admin` mount with the other
// admin routers, so a path-less guard would apply to all of them.
const guards = [noStore, requireAuth(), requirePermission('edit_pages')] as const;
const publishGuards = [noStore, requireAuth(), requirePermission('publish_pages')] as const;

adminSingletonRoutes.get(
  '/pages/:key',
  ...guards,
  validate({ params: pageKeyParams }),
  getAdminPageHandler
);

adminSingletonRoutes.put(
  '/pages/:key',
  ...guards,
  ifMatch,
  validate({ params: pageKeyParams, body: replaceBody }),
  replaceAdminPageHandler
);

adminSingletonRoutes.patch(
  '/pages/:key',
  ...guards,
  ifMatch,
  validate({ params: pageKeyParams, body: patchBody }),
  patchAdminPageHandler
);

adminSingletonRoutes.get('/settings', ...guards, getAdminSettingsHandler);

adminSingletonRoutes.put(
  '/settings',
  ...guards,
  ifMatch,
  validate({ body: replaceBody }),
  replaceAdminSettingsHandler
);

adminSingletonRoutes.patch(
  '/settings',
  ...guards,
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
  ...publishGuards,
  validate({ params: pageKeyParams, body: publishBody }),
  publishAdminPageHandler
);
adminSingletonRoutes.delete(
  '/pages/:key/draft',
  ...publishGuards,
  validate({ params: pageKeyParams }),
  discardAdminPageDraftHandler
);
adminSingletonRoutes.delete(
  '/pages/:key/schedule',
  ...publishGuards,
  validate({ params: pageKeyParams }),
  cancelAdminPageScheduleHandler
);

adminSingletonRoutes.post(
  '/settings/publish',
  ...publishGuards,
  validate({ body: publishBody }),
  publishAdminSettingsHandler
);
adminSingletonRoutes.delete('/settings/draft', ...publishGuards, discardAdminSettingsDraftHandler);
adminSingletonRoutes.delete(
  '/settings/schedule',
  ...publishGuards,
  cancelAdminSettingsScheduleHandler
);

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
adminSingletonRoutes.delete(
  '/legal/:key/schedule',
  ...publishGuards,
  validate({ params: legalKeyParams }),
  cancelAdminLegalPageScheduleHandler
);

// "Delete section" (ADR-078).
adminSingletonRoutes.delete(
  '/pages/:key/sections/:section',
  ...guards,
  validate({ params: pageSectionParams }),
  deletePageSectionHandler
);
