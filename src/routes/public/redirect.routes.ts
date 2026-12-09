import { Router } from 'express';
import { resolveRedirectHandler } from '../../controllers/public/redirect.controller.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { resolveRedirectQuery } from '../../validators/redirect.validator.js';

/**
 * Never cached: a cached answer would hide a new redirect and skip the visit
 * count. The public read limiter on `/api/v1` covers it like any other read.
 */
export const redirectRoutes: Router = Router();

redirectRoutes.get(
  '/redirects/resolve',
  noStore,
  validate({ query: resolveRedirectQuery }),
  resolveRedirectHandler
);
