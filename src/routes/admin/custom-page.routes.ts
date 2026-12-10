import { Router } from 'express';
import { archiveCustomPageHandler } from '../../controllers/admin/custom-page.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { archiveCustomPageBody } from '../../validators/custom-page.validator.js';

/** Unpublishing a custom page takes it off the site, so `publish_pages` (ADR-103). */
export const adminCustomPageRoutes: Router = Router();

adminCustomPageRoutes.post(
  '/content/custom-pages/:id/archive',
  noStore,
  requireAuth(),
  requirePermission('publish_pages'),
  validate({ params: idParams, body: archiveCustomPageBody }),
  archiveCustomPageHandler
);
