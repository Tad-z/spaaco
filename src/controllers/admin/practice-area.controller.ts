import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  archivePracticeArea,
  duplicatePracticeArea,
  withTaggedPosts,
} from '../../services/practice-area-admin.service.js';
import type { ActorContext } from '../../services/content.service.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  collectExpandTargets,
  toAdminContent,
} from '../../serializers/admin-content.serializer.js';
import type { StoredDoc } from '../../serializers/admin-content.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  archivePracticeAreaBody,
  duplicatePracticeAreaBody,
} from '../../validators/practice-area.validator.js';

/** Duplicate and archive a practice area (ADR-086). */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, role: req.user.role };
};

async function serialize(doc: StoredDoc): Promise<ReturnType<typeof toAdminContent>> {
  const { mediaIds, personIds } = collectExpandTargets('practice-areas', [doc]);
  const [counted] = await withTaggedPosts([doc]);
  return toAdminContent('practice-areas', counted ?? doc, await buildExpanded(mediaIds, personIds));
}

export async function duplicatePracticeAreaHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, duplicatePracticeAreaBody);

  const doc = await duplicatePracticeArea(id, body, actorContext(req));

  res.status(201).json({ data: await serialize(doc) });
}

export async function archivePracticeAreaHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const { redirectTo } = readBody(req, archivePracticeAreaBody);

  const doc = await archivePracticeArea(id, redirectTo, actorContext(req));

  res.json({ data: await serialize(doc) });
}
