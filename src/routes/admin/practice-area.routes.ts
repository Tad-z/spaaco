import { Router } from 'express';
import {
  archivePracticeAreaHandler,
  duplicatePracticeAreaHandler,
} from '../../controllers/admin/practice-area.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  archivePracticeAreaBody,
  duplicatePracticeAreaBody,
} from '../../validators/practice-area.validator.js';

/**
 * Duplicate and archive a practice area (ADR-086). A copy is a new draft, so
 * `edit_pages`; archiving takes a page off the site, so `publish_pages`.
 */
export const adminPracticeAreaRoutes: Router = Router();

adminPracticeAreaRoutes.post(
  '/content/practice-areas/:id/duplicate',
  noStore,
  requireAuth(),
  requirePermission('edit_pages'),
  validate({ params: idParams, body: duplicatePracticeAreaBody }),
  duplicatePracticeAreaHandler
);

adminPracticeAreaRoutes.post(
  '/content/practice-areas/:id/archive',
  noStore,
  requireAuth(),
  requirePermission('publish_pages'),
  validate({ params: idParams, body: archivePracticeAreaBody }),
  archivePracticeAreaHandler
);
