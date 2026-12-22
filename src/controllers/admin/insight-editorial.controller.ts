import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  bulkUpdate,
  findDuplicates,
  unpublishWithOptions,
} from '../../services/insight-editorial.service.js';
import type { ActorContext, ContentDoc } from '../../services/content.service.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  collectExpandTargets,
  toAdminContent,
} from '../../serializers/admin-content.serializer.js';
import type { InsightAdmin, InsightDuplicate } from '../../types/api.js';
import { toRef } from '../../serializers/insight.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { bulkBody, unpublishBody } from '../../validators/insight-editorial.validator.js';

/** Insights editorial (ADR-094). Each action answers with the post as the editor shows it. */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, role: req.user.role };
};

async function toInsightAdmin(doc: ContentDoc): Promise<InsightAdmin> {
  const { mediaIds, personIds } = collectExpandTargets('insights', [doc]);
  return toAdminContent('insights', doc, await buildExpanded(mediaIds, personIds));
}

/** Bulk changes, the unpublish options and the duplicate warning (ADR-094). */
export async function bulkHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, bulkBody);
  res.json({ data: { updated: await bulkUpdate(body, actorContext(req)) } });
}

export async function unpublishHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, unpublishBody);
  res.json({ data: await toInsightAdmin(await unpublishWithOptions(id, body, actorContext(req))) });
}

export async function duplicatesHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const matches = await findDuplicates(id);
  const data: InsightDuplicate[] = matches.map((match) => ({
    post: toRef(match.post),
    publishedAt: match.publishedAt?.toISOString() ?? null,
    practiceAreas: match.practiceAreas,
    similarTitle: true,
    samePracticeArea: match.samePracticeArea,
  }));
  res.json({ data });
}
