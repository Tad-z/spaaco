import { Router } from 'express';
import {
  getContentVersionHandler,
  getSingletonVersionHandler,
  listContentVersionsHandler,
  listSingletonVersionsHandler,
  restoreContentVersionHandler,
  restoreSingletonVersionHandler,
} from '../../controllers/admin/version.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import {
  requireContentPermission,
  requirePagePermission,
  requirePermission,
} from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { pageKeyParams } from '../../validators/page.validator.js';
import { legalKeyParams } from '../../validators/legal-page.validator.js';
import { adminItemParams } from '../../validators/content.validator.js';
import {
  contentVersionParams,
  legalVersionParams,
  listVersionsQuery,
  pageVersionParams,
  versionNumberParams,
} from '../../validators/version.validator.js';

/**
 * Version history (ADR-076). Each route carries the guards of the record it
 * belongs to (ADR-079): reading versions needs what reading the record needs
 * (`edit_pages`, or the content read permission); restoring, which can publish,
 * needs what publishing it needs (`publish_pages`, or the content publish one).
 * Pages open with `careers` too for the Careers page, and settings need
 * `users_roles_settings` throughout (ADR-147).
 */
export const adminVersionRoutes: Router = Router();

const editPages = [noStore, requireAuth(), requirePermission('edit_pages')] as const;
const publishPages = [noStore, requireAuth(), requirePermission('publish_pages')] as const;
const settingsOnly = [noStore, requireAuth(), requirePermission('users_roles_settings')] as const;
const guardsFor = {
  page: {
    read: [noStore, requireAuth(), requirePagePermission('edit')],
    restore: [noStore, requireAuth(), requirePagePermission('publish')],
  },
  settings: { read: settingsOnly, restore: settingsOnly },
  legal: { read: editPages, restore: publishPages },
} as const;
const contentRead = [noStore, requireAuth(), requireContentPermission('read')] as const;
const contentRestore = [noStore, requireAuth(), requireContentPermission('publish')] as const;

const singletons = [
  { kind: 'page', base: '/pages/:key', params: pageKeyParams, numbered: pageVersionParams },
  { kind: 'settings', base: '/settings', params: undefined, numbered: versionNumberParams },
  { kind: 'legal', base: '/legal/:key', params: legalKeyParams, numbered: legalVersionParams },
] as const;

for (const { kind, base, params, numbered } of singletons) {
  const { read, restore } = guardsFor[kind];
  adminVersionRoutes.get(
    `${base}/versions`,
    ...read,
    validate(
      params === undefined ? { query: listVersionsQuery } : { params, query: listVersionsQuery }
    ),
    listSingletonVersionsHandler(kind)
  );
  adminVersionRoutes.get(
    `${base}/versions/:number`,
    ...read,
    validate({ params: numbered }),
    getSingletonVersionHandler(kind)
  );
  adminVersionRoutes.post(
    `${base}/versions/:number/restore`,
    ...restore,
    validate({ params: numbered }),
    restoreSingletonVersionHandler(kind)
  );
}

adminVersionRoutes.get(
  '/content/:collection/:id/versions',
  ...contentRead,
  validate({ params: adminItemParams, query: listVersionsQuery }),
  listContentVersionsHandler
);
adminVersionRoutes.get(
  '/content/:collection/:id/versions/:number',
  ...contentRead,
  validate({ params: contentVersionParams }),
  getContentVersionHandler
);
adminVersionRoutes.post(
  '/content/:collection/:id/versions/:number/restore',
  ...contentRestore,
  validate({ params: contentVersionParams }),
  restoreContentVersionHandler
);
