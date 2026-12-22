import { Router } from 'express';
import {
  createCategoryHandler,
  deleteCategoryHandler,
  listCategoriesHandler,
  reorderCategoriesHandler,
  updateCategoryHandler,
} from '../../controllers/admin/insight-category.controller.js';
import {
  bulkHandler,
  duplicatesHandler,
  unpublishHandler,
} from '../../controllers/admin/insight-editorial.controller.js';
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
import { bulkBody, unpublishBody } from '../../validators/insight-editorial.validator.js';

/**
 * Insights editorial beyond the post itself (ADR-092 to ADR-094). Reading is
 * `edit_pages`; changing what is live — categories, the site menu — is
 * `publish_pages`, as for any content (ADR-147).
 */
export const adminInsightRoutes: Router = Router();

const readers = [noStore, requireAuth(), requirePermission('edit_pages')] as const;
const approvers = [noStore, requireAuth(), requirePermission('publish_pages')] as const;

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

// Bulk changes, the unpublish options and the duplicate warning (ADR-094).
adminInsightRoutes.post('/insights/bulk', ...approvers, validate({ body: bulkBody }), bulkHandler);
adminInsightRoutes.post(
  '/insights/:id/unpublish',
  ...approvers,
  validate({ params: idParams, body: unpublishBody }),
  unpublishHandler
);
adminInsightRoutes.get(
  '/insights/:id/duplicates',
  ...readers,
  validate({ params: idParams }),
  duplicatesHandler
);
