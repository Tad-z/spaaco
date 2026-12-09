import type { Request, Response } from 'express';
import { adminSearch } from '../../services/admin-search.service.js';
import { linkTargets } from '../../services/link-target.service.js';
import { toAdminSearchResults } from '../../serializers/admin-search.serializer.js';
import { readQuery } from '../../middlewares/validate.middleware.js';
import { searchQuery } from '../../validators/common.validator.js';
import { linkTargetsQuery } from '../../validators/admin-search.validator.js';

export async function adminSearchHandler(req: Request, res: Response): Promise<void> {
  const { q } = readQuery(req, searchQuery);
  res.json({ data: toAdminSearchResults(await adminSearch(q)) });
}

export async function linkTargetsHandler(req: Request, res: Response): Promise<void> {
  const { q, type } = readQuery(req, linkTargetsQuery);
  res.json({ data: await linkTargets(q, type) });
}
