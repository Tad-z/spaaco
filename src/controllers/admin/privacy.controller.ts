import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  erasePersonalData,
  exportPersonalData,
  findPersonalData,
  getPrivacyOverview,
  listPrivacyRequests,
  updateRetention,
} from '../../services/privacy.service.js';
import {
  exportAllContent,
  listIntegrations,
  listTestMailbox,
} from '../../services/site-admin.service.js';
import {
  toPersonalDataCsv,
  toPrivacyFindResult,
  toPrivacyOverview,
  toPrivacyRequestAdmin,
} from '../../serializers/privacy.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readBody, readQuery } from '../../middlewares/validate.middleware.js';
import {
  listPrivacyRequestsQuery,
  privacyQueryBody,
  privacyRetentionBody,
} from '../../validators/privacy.validator.js';

/** Site settings: Privacy and data, Export and backup, Integrations (T1, T4, T5; ADR-144). */

const actorContext = (req: Request): { actorId: Types.ObjectId } => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

const today = (): string => new Date().toISOString().slice(0, 10);

export async function getPrivacyHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: toPrivacyOverview(await getPrivacyOverview()) });
}

export async function updateRetentionHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, privacyRetentionBody);
  res.json({ data: toPrivacyOverview(await updateRetention(body, actorContext(req))) });
}

export async function findPersonalDataHandler(req: Request, res: Response): Promise<void> {
  const { query } = readBody(req, privacyQueryBody);
  res.json({ data: toPrivacyFindResult(await findPersonalData(query, actorContext(req))) });
}

export async function exportPersonalDataHandler(req: Request, res: Response): Promise<void> {
  const { query } = readBody(req, privacyQueryBody);
  const data = await exportPersonalData(query, actorContext(req));

  res
    .type('text/csv; charset=utf-8')
    .attachment(`personal-data-${today()}.csv`)
    .send(toPersonalDataCsv({ ...data }));
}

export async function erasePersonalDataHandler(req: Request, res: Response): Promise<void> {
  const { query } = readBody(req, privacyQueryBody);
  res.json({ data: toPrivacyRequestAdmin(await erasePersonalData(query, actorContext(req))) });
}

export async function listPrivacyRequestsHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listPrivacyRequestsQuery);
  const { items, total } = await listPrivacyRequests(query);

  res.json({
    data: items.map(toPrivacyRequestAdmin),
    meta: toMeta(query.page, query.pageSize, total),
  });
}

export async function exportContentHandler(req: Request, res: Response): Promise<void> {
  const content = await exportAllContent(actorContext(req));
  res.attachment(`site-content-${today()}.json`).json(content);
}

export async function listIntegrationsHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: await listIntegrations() });
}

export function testMailboxHandler(_req: Request, res: Response): void {
  res.json({ data: listTestMailbox() });
}
