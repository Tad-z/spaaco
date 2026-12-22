import { Router } from 'express';
import {
  changeRoleHandler,
  deactivateUserHandler,
  getUserHandler,
  inviteUserHandler,
  listActivityHandler,
  listAuditLogsHandler,
  listUserActivityHandler,
  listUsersHandler,
  reactivateUserHandler,
  revokeUserSessionsHandler,
  sendPasswordResetHandler,
  updateUserHandler,
} from '../../controllers/admin/user.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams, pagination } from '../../validators/common.validator.js';
import {
  deactivateBody,
  inviteUserBody,
  listActivityQuery,
  listAuditQuery,
  roleChangeBody,
  updateUserBody,
} from '../../validators/auth.validator.js';

/**
 * Accounts and the audit trail need `users_roles_settings` (ADR-079); the
 * account lifecycle is ADR-080.
 *
 * The guards are attached per route rather than with `router.use(...)`: this
 * router is mounted at `/admin` alongside the others, and a path-less `use`
 * would apply to every `/admin/*` request passing through it.
 */
export const adminUserRoutes: Router = Router();

const guards = [noStore, requireAuth(), requirePermission('users_roles_settings')] as const;
const byId = validate({ params: idParams });

adminUserRoutes.get('/users', ...guards, validate({ query: pagination }), listUsersHandler);
adminUserRoutes.post('/users', ...guards, validate({ body: inviteUserBody }), inviteUserHandler);
adminUserRoutes.get('/users/:id', ...guards, byId, getUserHandler);
adminUserRoutes.patch(
  '/users/:id',
  ...guards,
  validate({ params: idParams, body: updateUserBody }),
  updateUserHandler
);
adminUserRoutes.post(
  '/users/:id/role',
  ...guards,
  validate({ params: idParams, body: roleChangeBody }),
  changeRoleHandler
);
adminUserRoutes.post('/users/:id/password-reset', ...guards, byId, sendPasswordResetHandler);
adminUserRoutes.post(
  '/users/:id/deactivate',
  ...guards,
  validate({ params: idParams, body: deactivateBody }),
  deactivateUserHandler
);
adminUserRoutes.post('/users/:id/reactivate', ...guards, byId, reactivateUserHandler);
adminUserRoutes.get(
  '/users/:id/activity',
  ...guards,
  validate({ params: idParams, query: pagination }),
  listUserActivityHandler
);

// The step the compromised-account procedure in docs/RUNBOOK.md depends on:
// ending somebody else's sessions without knowing their password.
adminUserRoutes.post('/users/:id/revoke-sessions', ...guards, byId, revokeUserSessionsHandler);

adminUserRoutes.get(
  '/audit-logs',
  ...guards,
  validate({ query: listAuditQuery }),
  listAuditLogsHandler
);

// The activity log (ADR-149). Read only: no route edits or deletes an entry.
adminUserRoutes.get(
  '/activity',
  ...guards,
  validate({ query: listActivityQuery }),
  listActivityHandler
);
