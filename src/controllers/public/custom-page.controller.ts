import type { Request, Response } from 'express';
import { getCustomPage } from '../../services/custom-page.service.js';
import { toCustomPage } from '../../serializers/custom-page.serializer.js';
import { readParams } from '../../middlewares/validate.middleware.js';
import { slugParams } from '../../validators/common.validator.js';

export async function getCustomPageHandler(req: Request, res: Response): Promise<void> {
  const { slug } = readParams(req, slugParams);
  const { page, refs } = await getCustomPage(slug, { preview: req.preview });
  res.json({ data: toCustomPage(page, refs) });
}
