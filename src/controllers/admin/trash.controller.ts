import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import { listTrash } from '../../services/trash.service.js';
import { previewTrashRestore, restoreTrashItem } from '../../services/trash-restore.service.js';
import type { RestoreContext } from '../../services/trash-restore.service.js';
import { toTrashItem, toTrashRestoreResult } from '../../serializers/trash.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readBody, readParams, readQuery } from '../../middlewares/validate.middleware.js';
import {
  listTrashQuery,
  restoreTrashBody,
  trashItemParams,
} from '../../validators/trash.validator.js';

/** Trash (ADR-077): list and restore. */

const actor = (req: Request): RestoreContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

export async function listTrashHandler(req: Request, res: Response): Promise<void> {
  const { page, pageSize } = readQuery(req, listTrashQuery);
  const { items, total } = await listTrash(page, pageSize);
  const now = new Date();

  res.json({
    data: items.map((item) => toTrashItem(item, now)),
    meta: toMeta(page, pageSize, total),
  });
}

export async function restoreTrashHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, trashItemParams);
  const { as } = readBody(req, restoreTrashBody);

  res.json({ data: toTrashRestoreResult(await restoreTrashItem(id, as, actor(req))) });
}

export async function previewTrashRestoreHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, trashItemParams);
  res.json({ data: { comesBackWith: await previewTrashRestore(id) } });
}
