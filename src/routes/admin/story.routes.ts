import { Router } from 'express';
import {
  moveCandidatesHandler,
  moveFromInsightHandler,
  tagStoriesHandler,
} from '../../controllers/admin/story.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { moveFromInsightBody, tagStoriesBody } from '../../validators/story.validator.js';

/**
 * Responsible Business actions beyond one story's edit (ADR-124). Both change
 * live stories at once, so they need `publish_pages`; the list of posts to
 * move is for any page editor.
 */
export const adminStoryRoutes: Router = Router();

const publishers = [noStore, requireAuth(), requirePermission('publish_pages')] as const;

adminStoryRoutes.post(
  '/stories/tag',
  ...publishers,
  validate({ body: tagStoriesBody }),
  tagStoriesHandler
);

adminStoryRoutes.get(
  '/stories/move-candidates',
  noStore,
  requireAuth(),
  requirePermission('edit_pages'),
  moveCandidatesHandler
);

adminStoryRoutes.post(
  '/stories/move-from-insight/:id',
  ...publishers,
  validate({ params: idParams, body: moveFromInsightBody }),
  moveFromInsightHandler
);
