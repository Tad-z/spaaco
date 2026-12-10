import { Router } from 'express';
import {
  createCategoryHandler,
  deleteCategoryHandler,
  listCategoriesHandler,
  reorderCategoriesHandler,
  updateCategoryHandler,
} from '../../controllers/admin/insight-category.controller.js';
import {
  approveHandler,
  bulkHandler,
  commentHandler,
  duplicatesHandler,
  listReviewersHandler,
  resolveCommentHandler,
  sendBackHandler,
  submitHandler,
  unpublishHandler,
} from '../../controllers/admin/insight-review.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import {
  requireContentPermission,
  requirePermission,
} from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { reorderBody } from '../../validators/content.validator.js';
import {
  createCategoryBody,
  updateCategoryBody,
} from '../../validators/insight-category.validator.js';
import {
  approveBody,
  bulkBody,
  commentBody,
  commentParams,
  resolveCommentBody,
  sendBackBody,
  submitBody,
  unpublishBody,
} from '../../validators/insight-review.validator.js';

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

// The review workflow (ADR-093). An author submits and resolves comments on
// their own posts; reviewing is approve_insights.
const author = [noStore, requireAuth(), requireContentPermission('edit', 'insights')] as const;

adminInsightRoutes.get('/insights/reviewers', ...readers, listReviewersHandler);
adminInsightRoutes.post(
  '/insights/:id/submit',
  ...author,
  validate({ params: idParams, body: submitBody }),
  submitHandler
);
adminInsightRoutes.post(
  '/insights/:id/comments',
  ...approvers,
  validate({ params: idParams, body: commentBody }),
  commentHandler
);
adminInsightRoutes.patch(
  '/insights/:id/comments/:commentId',
  ...author,
  validate({ params: commentParams, body: resolveCommentBody }),
  resolveCommentHandler
);
adminInsightRoutes.post(
  '/insights/:id/send-back',
  ...approvers,
  validate({ params: idParams, body: sendBackBody }),
  sendBackHandler
);
adminInsightRoutes.post(
  '/insights/:id/approve',
  ...approvers,
  validate({ params: idParams, body: approveBody }),
  approveHandler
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
