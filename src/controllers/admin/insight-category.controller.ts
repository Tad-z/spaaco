import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  createCategory,
  deleteCategory,
  listCategoriesForAdmin,
  reorderCategories,
  updateCategory,
} from '../../services/insight-category.service.js';
import type { ActorContext } from '../../services/content.service.js';
import { toCategoryAdmin } from '../../serializers/insight-category.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { reorderBody } from '../../validators/content.validator.js';
import {
  createCategoryBody,
  updateCategoryBody,
} from '../../validators/insight-category.validator.js';

/** Insight categories (ADR-092). */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, roles: req.user.roles };
};

export async function listCategoriesHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: (await listCategoriesForAdmin()).map(toCategoryAdmin) });
}

export async function createCategoryHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, createCategoryBody);
  res.status(201).json({ data: toCategoryAdmin(await createCategory(body, actorContext(req))) });
}

export async function updateCategoryHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, updateCategoryBody);
  res.json({ data: toCategoryAdmin(await updateCategory(id, body, actorContext(req))) });
}

export async function deleteCategoryHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  await deleteCategory(id, actorContext(req));
  res.status(204).end();
}

export async function reorderCategoriesHandler(req: Request, res: Response): Promise<void> {
  const { ids } = readBody(req, reorderBody);
  await reorderCategories(ids, actorContext(req));
  res.status(204).end();
}
