import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import { createLegalPage, listLegalPages } from '../../services/legal-page.service.js';
import { toAdminLegalPage, toLegalPageListItem } from '../../serializers/legal-page.serializer.js';
import { readBody } from '../../middlewares/validate.middleware.js';
import { legalPageCreateSchema } from '../../validators/legal-page.validator.js';

/**
 * The Terms & Privacy list and new legal pages (ADR-089).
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
