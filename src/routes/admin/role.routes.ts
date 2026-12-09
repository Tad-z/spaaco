import { Router } from 'express';
import {
  createRoleHandler,
  deleteRoleHandler,
  listRolesHandler,
  updateRoleHandler,
} from '../../controllers/admin/role.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { createRoleBody, roleKeyParams, updateRoleBody } from '../../validators/role.validator.js';

/** Roles and their permissions (ADR-079): `users_roles_settings` only. */
export const adminRoleRoutes: Router = Router();

const guards = [noStore, requireAuth(), requirePermission('users_roles_settings')] as const;

adminRoleRoutes.get('/roles', ...guards, listRolesHandler);
adminRoleRoutes.post('/roles', ...guards, validate({ body: createRoleBody }), createRoleHandler);
adminRoleRoutes.patch(
  '/roles/:key',
  ...guards,
  validate({ params: roleKeyParams, body: updateRoleBody }),
  updateRoleHandler
);
adminRoleRoutes.delete(
  '/roles/:key',
  ...guards,
  validate({ params: roleKeyParams }),
  deleteRoleHandler
);
