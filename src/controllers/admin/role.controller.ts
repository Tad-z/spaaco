import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import { createRole, deleteRole, listRoles, updateRole } from '../../services/role.service.js';
import { toRole } from '../../serializers/role.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { createRoleBody, roleKeyParams, updateRoleBody } from '../../validators/role.validator.js';
import type { Types } from 'mongoose';

const actor = (req: Request): Types.ObjectId => {
  if (!req.user) throw new UnauthenticatedError();
  return req.user.id;
};

export async function listRolesHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: (await listRoles()).map(toRole) });
}

export async function createRoleHandler(req: Request, res: Response): Promise<void> {
  const role = await createRole(readBody(req, createRoleBody), actor(req));
  res.status(201).json({ data: toRole(role) });
}

export async function updateRoleHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, roleKeyParams);
  const role = await updateRole(key, readBody(req, updateRoleBody), actor(req));
  res.json({ data: toRole(role) });
}

export async function deleteRoleHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, roleKeyParams);
  await deleteRole(key, actor(req));
  res.status(204).end();
}
