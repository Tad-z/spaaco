import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  createLegalPage,
  listLegalApprovers,
  listLegalPages,
  requestLegalApproval,
  sendBackLegalApproval,
} from '../../services/legal-page.service.js';
import { toAdminLegalPage, toLegalPageListItem } from '../../serializers/legal-page.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import {
  legalApprovalSchema,
  legalKeyParams,
  legalPageCreateSchema,
  legalSendBackSchema,
} from '../../validators/legal-page.validator.js';

/**
 * The Terms & Privacy list, new legal pages (ADR-089) and approval (ADR-090).
 * Reading, editing and publishing one page are the singleton routes under
 * `/admin/legal/:key`.
 */

export async function listAdminLegalPagesHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: (await listLegalPages()).map(toLegalPageListItem) });
}

export async function createAdminLegalPageHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) throw new UnauthenticatedError();
  const body = readBody(req, legalPageCreateSchema);

  res.status(201).json({ data: toAdminLegalPage(await createLegalPage(body, req.user.id)) });
}

export async function listLegalApproversHandler(req: Request, res: Response): Promise<void> {
  const { key } = readParams(req, legalKeyParams);

  res.json({ data: await listLegalApprovers(key) });
}

export async function requestLegalApprovalHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) throw new UnauthenticatedError();
  const { key } = readParams(req, legalKeyParams);
  const body = readBody(req, legalApprovalSchema);

  res.json({ data: toAdminLegalPage(await requestLegalApproval(key, body, req.user.id)) });
}

export async function sendBackLegalApprovalHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) throw new UnauthenticatedError();
  const { key } = readParams(req, legalKeyParams);
  const body = readBody(req, legalSendBackSchema);

  res.json({
    data: toAdminLegalPage(await sendBackLegalApproval(key, body.note ?? null, req.user.id)),
  });
}
