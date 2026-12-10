import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import { archiveCustomPage } from '../../services/custom-page.service.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  collectExpandTargets,
  toAdminContent,
} from '../../serializers/admin-content.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import { archiveCustomPageBody } from '../../validators/custom-page.validator.js';

/** Unpublish a custom page with a redirect choice (ADR-103). */
export async function archiveCustomPageHandler(req: Request, res: Response): Promise<void> {
  if (!req.user) throw new UnauthenticatedError();
  const { id } = readParams(req, idParams);
  const { redirectTo } = readBody(req, archiveCustomPageBody);

  const doc = await archiveCustomPage(id, redirectTo, {
    actorId: req.user.id,
    roles: req.user.roles,
  });

  const { mediaIds, personIds } = collectExpandTargets('custom-pages', [doc]);
  res.json({
    data: toAdminContent('custom-pages', doc, await buildExpanded(mediaIds, personIds)),
  });
}
