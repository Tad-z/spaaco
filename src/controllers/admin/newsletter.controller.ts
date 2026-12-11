import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  deleteSubscriber,
  exportSubscribers,
  listSubscribers,
} from '../../services/newsletter.service.js';
import {
  toNewsletterCsv,
  toNewsletterSubscriberAdmin,
  toSubscriberListMeta,
} from '../../serializers/newsletter.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readBody, readParams, readQuery } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  exportNewsletterSubscribersQuery,
  listNewsletterSubscribersQuery,
  removeNewsletterSubscriberBody,
} from '../../validators/newsletter.validator.js';

/** requireAuth guarantees this, but the type does not, so it is checked once. */
const actorContext = (req: Request): { actorId: Types.ObjectId } => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

export async function listSubscribersHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listNewsletterSubscribersQuery);
  const { items, total, counts } = await listSubscribers(query, actorContext(req));

  res.json({
    data: items.map(toNewsletterSubscriberAdmin),
    meta: toSubscriberListMeta(toMeta(query.page, query.pageSize, total), counts),
  });
}

export async function exportSubscribersHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, exportNewsletterSubscribersQuery);
  const rows = await exportSubscribers(query, actorContext(req));
  const date = new Date().toISOString().slice(0, 10);

  res
    .type('text/csv; charset=utf-8')
    .attachment(`newsletter-subscribers-${date}.csv`)
    .send(toNewsletterCsv(rows, query.who === 'everyone'));
}

export async function deleteSubscriberHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  // The note is optional, and a DELETE may come with no body at all.
  const body = readBody(req, removeNewsletterSubscriberBody);
  await deleteSubscriber(id, body, actorContext(req));

  res.status(204).end();
}
