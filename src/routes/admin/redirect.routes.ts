import { Router } from 'express';
import {
  createRedirectHandler,
  deleteRedirectHandler,
  listRedirectsHandler,
  updateRedirectHandler,
} from '../../controllers/admin/redirect.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  createRedirectBody,
  listRedirectsQuery,
  updateRedirectBody,
} from '../../validators/redirect.validator.js';

/** Redirects are part of the site's structure: editors and administrators (ADR-083). */
export const adminRedirectRoutes: Router = Router();

const guarded = [noStore, requireAuth(), requirePermission('edit_pages')] as const;

adminRedirectRoutes.get(
  '/redirects',
  ...guarded,
  validate({ query: listRedirectsQuery }),
  listRedirectsHandler
);
adminRedirectRoutes.post(
  '/redirects',
  ...guarded,
  validate({ body: createRedirectBody }),
  createRedirectHandler
);
adminRedirectRoutes.patch(
  '/redirects/:id',
  ...guarded,
  validate({ params: idParams, body: updateRedirectBody }),
  updateRedirectHandler
);
adminRedirectRoutes.delete(
  '/redirects/:id',
  ...guarded,
  validate({ params: idParams }),
  deleteRedirectHandler
);
