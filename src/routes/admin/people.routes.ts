import { Router } from 'express';
import {
  getLeaverSummaryHandler,
  markLeaverHandler,
} from '../../controllers/admin/people.controller.js';
import {
  createGuestAuthorHandler,
  linkGuestAuthorHandler,
  listGuestAuthorsHandler,
} from '../../controllers/admin/guest-author.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { leaveBody } from '../../validators/person.validator.js';
import {
  createGuestAuthorBody,
  linkGuestAuthorBody,
} from '../../validators/guest-author.validator.js';

/**
 * Our People beyond the profile CRUD (ADR-087): the leaver flow and guest
 * authors. Both change other people's bylines, so both need
 * `edit_any_profile`.
 */
export const adminPeopleRoutes: Router = Router();

const anyProfile = [noStore, requireAuth(), requirePermission('edit_any_profile')] as const;

adminPeopleRoutes.get(
  '/people/:id/leave',
  ...anyProfile,
  validate({ params: idParams }),
  getLeaverSummaryHandler
);
adminPeopleRoutes.post(
  '/people/:id/leave',
  ...anyProfile,
  validate({ params: idParams, body: leaveBody }),
  markLeaverHandler
);

adminPeopleRoutes.get('/guest-authors', ...anyProfile, listGuestAuthorsHandler);
adminPeopleRoutes.post(
  '/guest-authors',
  ...anyProfile,
  validate({ body: createGuestAuthorBody }),
  createGuestAuthorHandler
);
adminPeopleRoutes.post(
  '/guest-authors/:id/link',
  ...anyProfile,
  validate({ params: idParams, body: linkGuestAuthorBody }),
  linkGuestAuthorHandler
);
