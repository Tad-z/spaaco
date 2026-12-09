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
import { requireRole } from '../../middlewares/require-role.middleware.js';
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
 * `editor` and above, and no `hr`: the matrix in docs/API.md grants HR the
 * jobs *collection*, not the page documents the site is built from.
 */
export const adminSingletonRoutes: Router = Router();

// Per route, never `router.use`: these share the `/admin` mount with the other
// admin routers, so a path-less guard would apply to all of them.
const guards = [noStore, requireAuth(), requireRole('editor')] as const;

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
  ...guards,
  validate({ params: pageKeyParams, body: publishBody }),
  publishAdminPageHandler
);
adminSingletonRoutes.delete(
  '/pages/:key/draft',
  ...guards,
  validate({ params: pageKeyParams }),
  discardAdminPageDraftHandler
);
adminSingletonRoutes.delete(
  '/pages/:key/schedule',
  ...guards,
  validate({ params: pageKeyParams }),
  cancelAdminPageScheduleHandler
);

adminSingletonRoutes.post(
  '/settings/publish',
  ...guards,
  validate({ body: publishBody }),
  publishAdminSettingsHandler
);
adminSingletonRoutes.delete('/settings/draft', ...guards, discardAdminSettingsDraftHandler);
adminSingletonRoutes.delete('/settings/schedule', ...guards, cancelAdminSettingsScheduleHandler);

adminSingletonRoutes.post(
  '/legal/:key/publish',
  ...guards,
  validate({ params: legalKeyParams, body: publishBody }),
  publishAdminLegalPageHandler
);
adminSingletonRoutes.delete(
  '/legal/:key/draft',
  ...guards,
  validate({ params: legalKeyParams }),
  discardAdminLegalPageDraftHandler
);
adminSingletonRoutes.delete(
  '/legal/:key/schedule',
  ...guards,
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
