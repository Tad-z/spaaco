import { Router } from 'express';
import {
  adminSearchHandler,
  linkTargetsHandler,
} from '../../controllers/admin/admin-search.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { searchQuery } from '../../validators/common.validator.js';
import { linkTargetsQuery } from '../../validators/admin-search.validator.js';

/** Admin search and the link picker: editors and administrators (ADR-082). */
export const adminSearchRoutes: Router = Router();

const guarded = [noStore, requireAuth(), requirePermission('edit_pages')] as const;

adminSearchRoutes.get('/search', ...guarded, validate({ query: searchQuery }), adminSearchHandler);
adminSearchRoutes.get(
  '/link-targets',
  ...guarded,
  validate({ query: linkTargetsQuery }),
  linkTargetsHandler
);
