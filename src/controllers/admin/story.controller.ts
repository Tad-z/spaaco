import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import type { ActorContext } from '../../services/content.service.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  listMoveCandidates,
  moveInsightToStory,
  tagStories,
} from '../../services/story-admin.service.js';
import {
  collectExpandTargets,
  toAdminContent,
} from '../../serializers/admin-content.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { moveFromInsightBody, tagStoriesBody } from '../../validators/story.validator.js';
import type { StoryMoveCandidate } from '../../types/api.js';

/** Responsible Business actions beyond one story's edit (ADR-124). */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, roles: req.user.roles };
};

export async function tagStoriesHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, tagStoriesBody);
  res.json({ data: { updated: await tagStories(body, actorContext(req)) } });
}

export async function moveCandidatesHandler(_req: Request, res: Response): Promise<void> {
  const data: StoryMoveCandidate[] = await listMoveCandidates();
  res.json({ data });
}

export async function moveFromInsightHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, moveFromInsightBody);
  const doc = await moveInsightToStory(id, body, actorContext(req));
  const { mediaIds, personIds } = collectExpandTargets('stories', [doc]);
  res
    .status(201)
    .json({ data: toAdminContent('stories', doc, await buildExpanded(mediaIds, personIds)) });
}
