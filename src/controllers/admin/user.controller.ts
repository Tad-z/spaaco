import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import { listUsers, revokeUserSessions, updateUser } from '../../services/user.service.js';
import {
  changeRole,
  deactivateUser,
  getUserDetail,
  listUserActivity,
  reactivateUser,
} from '../../services/user-lifecycle.service.js';
import { createUser, giveTemporaryPassword, sendResetFor } from '../../services/account.service.js';
import { listActivity, listAuditLogs, record } from '../../services/audit.service.js';
import {
  toActivityEntry,
  toAdminUser,
  toAdminUserDetail,
  toAuditLogEntry,
  toDeactivateResult,
} from '../../serializers/user.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readBody, readParams, readQuery } from '../../middlewares/validate.middleware.js';
import { idParams, pagination } from '../../validators/common.validator.js';
import {
  deactivateBody,
  createUserBody,
  listActivityQuery,
  listAuditQuery,
  roleChangeBody,
  temporaryPasswordBody,
  updateUserBody,
} from '../../validators/auth.validator.js';

const actor = (req: Request): Types.ObjectId => {
  if (!req.user) throw new UnauthenticatedError();
  return req.user.id;
};

export async function listUsersHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, pagination);
  const { items, total } = await listUsers(query);

  res.json({ data: items.map(toAdminUser), meta: toMeta(query.page, query.pageSize, total) });
}

export async function createUserHandler(req: Request, res: Response): Promise<void> {
  const user = await createUser(readBody(req, createUserBody), actor(req));
  res.status(201).json({ data: toAdminUser(user) });
}

export async function getUserHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  res.json({ data: toAdminUserDetail(await getUserDetail(id)) });
}

export async function updateUserHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const user = await updateUser(id, readBody(req, updateUserBody), actor(req));

  res.json({ data: toAdminUser(user) });
}

export async function changeRoleHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, roleChangeBody);
  res.json({ data: toAdminUser(await changeRole(id, body.role, body.note, actor(req))) });
}

export async function temporaryPasswordHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, temporaryPasswordBody);
  res.json({
    data: toAdminUser(await giveTemporaryPassword(id, body.temporaryPassword, actor(req))),
  });
}

export async function sendPasswordResetHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  await sendResetFor(id, actor(req));
  res.status(204).end();
}

export async function deactivateUserHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, deactivateBody);
  res.json({ data: toDeactivateResult(await deactivateUser(id, body.reassignTo, actor(req))) });
}

export async function reactivateUserHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  res.json({ data: toAdminUser(await reactivateUser(id, actor(req))) });
}

export async function listUserActivityHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const query = readQuery(req, pagination);
  const { items, total } = await listUserActivity(id, query);

  res.json({ data: items.map(toAuditLogEntry), meta: toMeta(query.page, query.pageSize, total) });
}

export async function listAuditLogsHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listAuditQuery);
  const { items, total } = await listAuditLogs(query);

  res.json({
    data: items.map(toAuditLogEntry),
    meta: toMeta(query.page, query.pageSize, total),
  });
}

/** The activity log (ADR-149): read only. */
export async function listActivityHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listActivityQuery);
  const { items, total } = await listActivity(query);

  res.json({
    data: items.map(toActivityEntry),
    meta: toMeta(query.page, query.pageSize, total),
  });
}

export async function revokeUserSessionsHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);

  const user = await revokeUserSessions(id);

  await record({
    action: 'user.sessions.revoke',
    entity: 'user',
    entityId: user._id,
    actor: req.user?.id ?? null,
  });

  res.status(204).end();
}
