import { Router } from 'express';
import {
  listTrashHandler,
  previewTrashRestoreHandler,
  restoreTrashHandler,
} from '../../controllers/admin/trash.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import {
  listTrashQuery,
  restoreTrashBody,
  trashItemParams,
} from '../../validators/trash.validator.js';

/**
 * Trash (ADR-077), under `/admin/trash`. Editors may list and restore, as they
 * may delete. Nothing is deleted for good by hand: T6 shows only "Items are
 * deleted for good after 30 days", which the daily job does (ADR-132).
 */
export const adminTrashRoutes: Router = Router();

adminTrashRoutes.get(
  '/trash',
  noStore,
  requireAuth(),
  requirePermission('edit_pages'),
  validate({ query: listTrashQuery }),
  listTrashHandler
);

// "Comes back with" before a restore (T6-2, ADR-135).
adminTrashRoutes.get(
  '/trash/:id/restore-preview',
  noStore,
  requireAuth(),
  requirePermission('edit_pages'),
  validate({ params: trashItemParams }),
  previewTrashRestoreHandler
);

adminTrashRoutes.post(
  '/trash/:id/restore',
  noStore,
  requireAuth(),
  requirePermission('edit_pages'),
  validate({ params: trashItemParams, body: restoreTrashBody }),
  restoreTrashHandler
);
