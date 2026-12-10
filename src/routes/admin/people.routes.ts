import { Router } from 'express';
import {
  getLeaverSummaryHandler,
  markLeaverHandler,
} from '../../controllers/admin/people.controller.js';
import {
  createGuestAuthorHandler,
  deleteGuestAuthorHandler,
  linkGuestAuthorHandler,
  listGuestAuthorsHandler,
  updateGuestAuthorHandler,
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
  updateGuestAuthorBody,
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
adminPeopleRoutes.patch(
  '/guest-authors/:id',
  ...anyProfile,
  validate({ params: idParams, body: updateGuestAuthorBody }),
  updateGuestAuthorHandler
);
adminPeopleRoutes.delete(
  '/guest-authors/:id',
  ...anyProfile,
  validate({ params: idParams }),
  deleteGuestAuthorHandler
);
adminPeopleRoutes.post(
  '/guest-authors/:id/link',
  ...anyProfile,
  validate({ params: idParams, body: linkGuestAuthorBody }),
  linkGuestAuthorHandler
);
