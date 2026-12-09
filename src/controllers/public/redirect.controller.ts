import type { Request, Response } from 'express';
import { NotFoundError } from '../../core/errors.js';
import { countHitInBackground, resolveRedirect } from '../../services/redirect.service.js';
import { toRedirectResolution } from '../../serializers/redirect.serializer.js';
import { readQuery } from '../../middlewares/validate.middleware.js';
import { resolveRedirectQuery } from '../../validators/redirect.validator.js';

/** Before the site shows a 404, it asks here (ADR-083). */
export async function resolveRedirectHandler(req: Request, res: Response): Promise<void> {
  const { path } = readQuery(req, resolveRedirectQuery);
  const redirect = await resolveRedirect(path);
  if (!redirect) throw new NotFoundError('Redirect');

  res.json({ data: toRedirectResolution(redirect) });
  // Counted after answering, so the visitor never waits on the write.
  countHitInBackground(redirect._id);
}
