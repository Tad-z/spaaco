import { Router } from 'express';
import type { RequestHandler } from 'express';
import {
  cancelContentScheduleHandler,
  discardContentDraftHandler,
  createContentHandler,
  deleteContentHandler,
  getContentHandler,
  listContentHandler,
  publishContentHandler,
  reorderContentHandler,
  unpublishContentHandler,
  updateContentHandler,
} from '../../controllers/admin/content.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requireContentPermission } from '../../middlewares/require-permission.middleware.js';
import type { ContentAction } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { ifMatch } from '../../middlewares/if-match.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { publishBody } from '../../validators/publish.validator.js';
import {
  adminCollectionParams,
  adminItemParams,
  listContentQuery,
  reorderBody,
} from '../../validators/content.validator.js';

/**
 * Content CRUD, under `/admin/content/{collection}`.
 *
 * The `/content/` segment keeps these from colliding with the admin
 * singletons, which would otherwise depend on registration order (ADR-033).
 *
 * The permission depends on the collection and the action (ADR-079): jobs are
 * `careers`, people the profile permissions, insights write/approve, and the
 * rest `edit_pages` / `publish_pages`. See `requireContentPermission`.
 */
export const adminContentRoutes: Router = Router();

// Per route, for the same reason: a path-less `use` on a router sharing the
// `/admin` mount would apply to every admin request.
const guards = (action: ContentAction): RequestHandler[] => [
  noStore,
  requireAuth(),
  requireContentPermission(action),
];

adminContentRoutes.get(
  '/content/:collection',
  ...guards('read'),
  validate({ params: adminCollectionParams, query: listContentQuery }),
  listContentHandler
);

adminContentRoutes.post(
  '/content/:collection',
  ...guards('create'),
  validate({ params: adminCollectionParams }),
  createContentHandler
);

adminContentRoutes.patch(
  '/content/:collection/reorder',
  ...guards('reorder'),
  validate({ params: adminCollectionParams, body: reorderBody }),
  reorderContentHandler
);

adminContentRoutes.get(
  '/content/:collection/:id',
  ...guards('read'),
  validate({ params: adminItemParams }),
  getContentHandler
);

adminContentRoutes.patch(
  '/content/:collection/:id',
  ...guards('edit'),
  ifMatch,
  validate({ params: adminItemParams }),
  updateContentHandler
);

adminContentRoutes.delete(
  '/content/:collection/:id',
  ...guards('delete'),
  validate({ params: adminItemParams }),
  deleteContentHandler
);

adminContentRoutes.post(
  '/content/:collection/:id/publish',
  ...guards('publish'),
  validate({ params: adminItemParams, body: publishBody }),
  publishContentHandler
);

// Drafts and schedules (ADR-075).
adminContentRoutes.delete(
  '/content/:collection/:id/draft',
  ...guards('edit'),
  validate({ params: adminItemParams }),
  discardContentDraftHandler
);

// Only a post's schedule can be cancelled: I4-3 is the one screen that offers
// it ("You can change or cancel this until it goes live", ADR-132).
adminContentRoutes.delete(
  '/content/insights/:id/schedule',
  noStore,
  requireAuth(),
  requireContentPermission('publish', 'insights'),
  validate({ params: idParams }),
  cancelContentScheduleHandler
);

adminContentRoutes.post(
  '/content/:collection/:id/unpublish',
  ...guards('publish'),
  validate({ params: adminItemParams }),
  unpublishContentHandler
);
