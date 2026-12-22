import { Router } from 'express';
import {
  createTopicHandler,
  deleteTopicHandler,
  listTopicsHandler,
  reorderTopicsHandler,
  updateTopicHandler,
} from '../../controllers/admin/topic.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { reorderBody } from '../../validators/content.validator.js';
import { topicBody } from '../../validators/topic.validator.js';

/** Topics (ADR-155): editing the site, like insights themselves (ADR-147). */
export const adminTopicRoutes: Router = Router();

const editors = [noStore, requireAuth(), requirePermission('edit_pages')] as const;

adminTopicRoutes.get('/topics', ...editors, listTopicsHandler);
adminTopicRoutes.post('/topics', ...editors, validate({ body: topicBody }), createTopicHandler);
adminTopicRoutes.put(
  '/topics/order',
  ...editors,
  validate({ body: reorderBody }),
  reorderTopicsHandler
);
adminTopicRoutes.patch(
  '/topics/:id',
  ...editors,
  validate({ params: idParams, body: topicBody }),
  updateTopicHandler
);
adminTopicRoutes.delete(
  '/topics/:id',
  ...editors,
  validate({ params: idParams }),
  deleteTopicHandler
);
