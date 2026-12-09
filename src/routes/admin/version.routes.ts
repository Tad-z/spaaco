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
import { requireRole } from '../../middlewares/require-role.middleware.js';
import { requireContentAccess } from '../../middlewares/require-content-access.middleware.js';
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
  restoreVersionBody,
  versionNumberParams,
} from '../../validators/version.validator.js';

/**
 * Version history (ADR-076). Each route carries the guards of the record it
 * belongs to: editor and above for pages, settings and legal pages; the
 * content matrix (HR for jobs) for content items.
 */
export const adminVersionRoutes: Router = Router();

const singletonGuards = [noStore, requireAuth(), requireRole('editor')] as const;
const contentGuards = [noStore, requireAuth(), requireContentAccess] as const;

const singletons = [
  { kind: 'page', base: '/pages/:key', params: pageKeyParams, numbered: pageVersionParams },
  { kind: 'settings', base: '/settings', params: undefined, numbered: versionNumberParams },
  { kind: 'legal', base: '/legal/:key', params: legalKeyParams, numbered: legalVersionParams },
] as const;

for (const { kind, base, params, numbered } of singletons) {
  adminVersionRoutes.get(
    `${base}/versions`,
    ...singletonGuards,
    validate(
      params === undefined ? { query: listVersionsQuery } : { params, query: listVersionsQuery }
    ),
    listSingletonVersionsHandler(kind)
  );
  adminVersionRoutes.get(
    `${base}/versions/:number`,
    ...singletonGuards,
    validate({ params: numbered }),
    getSingletonVersionHandler(kind)
  );
  adminVersionRoutes.post(
    `${base}/versions/:number/restore`,
    ...singletonGuards,
    validate({ params: numbered, body: restoreVersionBody }),
    restoreSingletonVersionHandler(kind)
  );
}

adminVersionRoutes.get(
  '/content/:collection/:id/versions',
  ...contentGuards,
  validate({ params: adminItemParams, query: listVersionsQuery }),
  listContentVersionsHandler
);
adminVersionRoutes.get(
  '/content/:collection/:id/versions/:number',
  ...contentGuards,
  validate({ params: contentVersionParams }),
  getContentVersionHandler
);
adminVersionRoutes.post(
  '/content/:collection/:id/versions/:number/restore',
  ...contentGuards,
  validate({ params: contentVersionParams, body: restoreVersionBody }),
  restoreContentVersionHandler
);
