import { Router } from 'express';
import {
  createAdminLegalPageHandler,
  listAdminLegalPagesHandler,
  listLegalApproversHandler,
  requestLegalApprovalHandler,
  sendBackLegalApprovalHandler,
} from '../../controllers/admin/legal.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import {
  legalApprovalSchema,
  legalKeyParams,
  legalPageCreateSchema,
  legalSendBackSchema,
} from '../../validators/legal-page.validator.js';

/**
 * Terms & Privacy (ADR-089, ADR-090): the list of legal pages, a new one from
 * the template, and approval. Like editing a legal page, the list, creating
 * and sending for approval need `edit_pages`; sending back is the approver's,
 * so it needs `publish_pages`, as publishing (approving) does.
 */
export const adminLegalRoutes: Router = Router();

const guards = [noStore, requireAuth(), requirePermission('edit_pages')] as const;
const approverGuards = [noStore, requireAuth(), requirePermission('publish_pages')] as const;

adminLegalRoutes.get('/legal', ...guards, listAdminLegalPagesHandler);
adminLegalRoutes.post(
  '/legal',
  ...guards,
  validate({ body: legalPageCreateSchema }),
  createAdminLegalPageHandler
);

adminLegalRoutes.get(
  '/legal/:key/approvers',
  ...guards,
  validate({ params: legalKeyParams }),
  listLegalApproversHandler
);
adminLegalRoutes.post(
  '/legal/:key/approval',
  ...guards,
  validate({ params: legalKeyParams, body: legalApprovalSchema }),
  requestLegalApprovalHandler
);
adminLegalRoutes.post(
  '/legal/:key/approval/send-back',
  ...approverGuards,
  validate({ params: legalKeyParams, body: legalSendBackSchema }),
  sendBackLegalApprovalHandler
);
