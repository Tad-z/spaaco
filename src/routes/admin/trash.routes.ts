import { Router } from 'express';
import {
  listTrashHandler,
  purgeTrashHandler,
  restoreTrashHandler,
} from '../../controllers/admin/trash.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requireRole } from '../../middlewares/require-role.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import {
  listTrashQuery,
  restoreTrashBody,
  trashItemParams,
} from '../../validators/trash.validator.js';

/**
 * Trash (ADR-077), under `/admin/trash`. Editors may list and restore, as they
 * may delete; deleting for good is for administrators only.
 */
export const adminTrashRoutes: Router = Router();

adminTrashRoutes.get(
  '/trash',
  noStore,
  requireAuth(),
  requireRole('editor'),
  validate({ query: listTrashQuery }),
  listTrashHandler
);

adminTrashRoutes.post(
  '/trash/:id/restore',
  noStore,
  requireAuth(),
  requireRole('editor'),
  validate({ params: trashItemParams, body: restoreTrashBody }),
  restoreTrashHandler
);

adminTrashRoutes.delete(
  '/trash/:id',
  noStore,
  requireAuth(),
  requireRole(),
  validate({ params: trashItemParams }),
  purgeTrashHandler
);
