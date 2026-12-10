import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import { getLeaverSummary, markLeaver } from '../../services/person-leaver.service.js';
import type { ActorContext } from '../../services/content.service.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  collectExpandTargets,
  toAdminContent,
} from '../../serializers/admin-content.serializer.js';
import { toLeaverSummary } from '../../serializers/person.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { leaveBody } from '../../validators/person.validator.js';

/** Someone leaving the firm (ADR-087). */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, roles: req.user.roles };
};

export async function getLeaverSummaryHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  res.json({ data: toLeaverSummary(await getLeaverSummary(id)) });
}

export async function markLeaverHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, leaveBody);

  const doc = await markLeaver(id, body, actorContext(req));
  const { mediaIds, personIds } = collectExpandTargets('people', [doc]);

  res.json({ data: toAdminContent('people', doc, await buildExpanded(mediaIds, personIds)) });
}
