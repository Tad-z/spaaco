import type { Request, Response } from 'express';
import { getStoryBySlug, listStories } from '../../services/story.service.js';
import { toStoryCard, toStoryDetail } from '../../serializers/story.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { readParams, readQuery } from '../../middlewares/validate.middleware.js';
import { slugParams } from '../../validators/common.validator.js';
import { listStoriesQuery } from '../../validators/story.validator.js';

/** Responsible Business stories (ADR-121). */

export async function listStoriesHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listStoriesQuery);
  const { items, total } = await listStories({ ...query, preview: req.preview });

  res.json({ data: items.map(toStoryCard), meta: toMeta(query.page, query.pageSize, total) });
}

export async function getStoryHandler(req: Request, res: Response): Promise<void> {
  const { slug } = readParams(req, slugParams);
  res.json({ data: toStoryDetail(await getStoryBySlug(slug, { preview: req.preview })) });
}
