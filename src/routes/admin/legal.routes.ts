import { Router } from 'express';
import {
  createAdminLegalPageHandler,
  listAdminLegalPagesHandler,
} from '../../controllers/admin/legal.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { legalPageCreateSchema } from '../../validators/legal-page.validator.js';

/**
 * Terms & Privacy (ADR-089): the list of legal pages and a new one from the
 * template. Like editing a legal page, both need `edit_pages`; publishing is
 * the singleton publish route (ADR-153).
 */
export const adminLegalRoutes: Router = Router();

const guards = [noStore, requireAuth(), requirePermission('edit_pages')] as const;

adminLegalRoutes.get('/legal', ...guards, listAdminLegalPagesHandler);
adminLegalRoutes.post(
  '/legal',
  ...guards,
  validate({ body: legalPageCreateSchema }),
  createAdminLegalPageHandler
);
