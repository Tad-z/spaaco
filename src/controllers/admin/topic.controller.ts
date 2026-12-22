import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  createTopic,
  deleteTopic,
  listTopicsForAdmin,
  reorderTopics,
  updateTopic,
} from '../../services/topic.service.js';
import type { ActorContext } from '../../services/content.service.js';
import { toTopicAdmin } from '../../serializers/topic.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { reorderBody } from '../../validators/content.validator.js';
import { topicBody } from '../../validators/topic.validator.js';

/** Topics (ADR-155). */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, role: req.user.role };
};

export async function listTopicsHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: (await listTopicsForAdmin()).map(toTopicAdmin) });
}

export async function createTopicHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, topicBody);
  res.status(201).json({ data: toTopicAdmin(await createTopic(body, actorContext(req))) });
}

export async function updateTopicHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, topicBody);
  res.json({ data: toTopicAdmin(await updateTopic(id, body, actorContext(req))) });
}

export async function deleteTopicHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  await deleteTopic(id, actorContext(req));
  res.status(204).end();
}

export async function reorderTopicsHandler(req: Request, res: Response): Promise<void> {
  const { ids } = readBody(req, reorderBody);
  await reorderTopics(ids, actorContext(req));
  res.status(204).end();
}
