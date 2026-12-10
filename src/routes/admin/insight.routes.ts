import { Router } from 'express';
import {
  createCategoryHandler,
  deleteCategoryHandler,
  listCategoriesHandler,
  reorderCategoriesHandler,
  updateCategoryHandler,
} from '../../controllers/admin/insight-category.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { reorderBody } from '../../validators/content.validator.js';
import {
  createCategoryBody,
  updateCategoryBody,
} from '../../validators/insight-category.validator.js';

/**
 * Insights editorial beyond the post itself (ADR-092 to ADR-094). Reading is
 * for anyone who works on insights; changing what is live — categories, the
 * site menu — is `approve_insights`.
 */
export const adminInsightRoutes: Router = Router();

const readers = [
  noStore,
  requireAuth(),
  requirePermission('write_insights', 'approve_insights'),
] as const;
const approvers = [noStore, requireAuth(), requirePermission('approve_insights')] as const;

adminInsightRoutes.get('/insight-categories', ...readers, listCategoriesHandler);
adminInsightRoutes.post(
  '/insight-categories',
  ...approvers,
  validate({ body: createCategoryBody }),
  createCategoryHandler
);
adminInsightRoutes.put(
  '/insight-categories/order',
  ...approvers,
  validate({ body: reorderBody }),
  reorderCategoriesHandler
);
adminInsightRoutes.patch(
  '/insight-categories/:id',
  ...approvers,
  validate({ params: idParams, body: updateCategoryBody }),
  updateCategoryHandler
);
adminInsightRoutes.delete(
  '/insight-categories/:id',
  ...approvers,
  validate({ params: idParams }),
  deleteCategoryHandler
);
