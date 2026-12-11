import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  addComment,
  approve,
  listReviewers,
  resolveComment,
  sendBack,
  submitForReview,
} from '../../services/insight-review.service.js';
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
import type { InsightAdmin, InsightDuplicate, InsightReviewer } from '../../types/api.js';
import { toRef } from '../../serializers/insight.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  approveBody,
  bulkBody,
  commentBody,
  commentParams,
  resolveCommentBody,
  sendBackBody,
  submitBody,
  unpublishBody,
} from '../../validators/insight-review.validator.js';

/** The review workflow (ADR-093). Each action answers with the post as the editor shows it. */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, role: req.user.role };
};

async function toInsightAdmin(doc: ContentDoc): Promise<InsightAdmin> {
  const { mediaIds, personIds } = collectExpandTargets('insights', [doc]);
  return toAdminContent('insights', doc, await buildExpanded(mediaIds, personIds));
}

export async function listReviewersHandler(_req: Request, res: Response): Promise<void> {
  const reviewers = await listReviewers();
  const data: InsightReviewer[] = reviewers.map((reviewer) => ({
    id: reviewer._id.toHexString(),
    name: reviewer.name,
    person: reviewer.person?.toHexString() ?? null,
  }));
  res.json({ data });
}

export async function submitHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, submitBody);
  res.json({ data: await toInsightAdmin(await submitForReview(id, body, actorContext(req))) });
}

export async function commentHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, commentBody);
  res.json({ data: await toInsightAdmin(await addComment(id, body, actorContext(req))) });
}

export async function resolveCommentHandler(req: Request, res: Response): Promise<void> {
  const { id, commentId } = readParams(req, commentParams);
  const { resolved } = readBody(req, resolveCommentBody);
  const doc = await resolveComment(id, commentId, resolved, actorContext(req));
  res.json({ data: await toInsightAdmin(doc) });
}

export async function sendBackHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const { message } = readBody(req, sendBackBody);
  res.json({ data: await toInsightAdmin(await sendBack(id, message, actorContext(req))) });
}

export async function approveHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, approveBody);
  const doc = await approve(
    id,
    {
      at: body.at ? new Date(body.at) : null,
      notifyAuthor: body.notifyAuthor,
      showOnHome: body.showOnHome,
    },
    actorContext(req)
  );
  res.json({ data: await toInsightAdmin(doc) });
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
    similarTitle: match.similarTitle,
    samePracticeArea: match.samePracticeArea,
    similarParagraphs: match.similarParagraphs,
  }));
  res.json({ data });
}
