import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  createRedirect,
  deleteRedirect,
  listRedirects,
  updateRedirect,
} from '../../services/redirect.service.js';
import { toRedirectAdmin } from '../../serializers/redirect.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readBody, readParams, readQuery } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  createRedirectBody,
  listRedirectsQuery,
  updateRedirectBody,
} from '../../validators/redirect.validator.js';

/** requireAuth guarantees this, but the type does not, so it is checked once. */
const actorContext = (req: Request): { actorId: Types.ObjectId } => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

export async function listRedirectsHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listRedirectsQuery);
  const { items, total } = await listRedirects(query);

  res.json({
    data: items.map(toRedirectAdmin),
    meta: toMeta(query.page, query.pageSize, total),
  });
}

export async function createRedirectHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, createRedirectBody);
  res.status(201).json({ data: toRedirectAdmin(await createRedirect(body, actorContext(req))) });
}

export async function updateRedirectHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, updateRedirectBody);
  res.json({ data: toRedirectAdmin(await updateRedirect(id, body, actorContext(req))) });
}

export async function deleteRedirectHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  await deleteRedirect(id, actorContext(req));
  res.status(204).end();
}
