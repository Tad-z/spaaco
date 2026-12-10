import { Router } from 'express';
import { getCustomPageHandler } from '../../controllers/public/custom-page.controller.js';
import { optionalPreviewAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { slugParams } from '../../validators/common.validator.js';

/** Pages the firm adds under Other pages (ADR-103). */
export const customPageRoutes: Router = Router();

customPageRoutes.get(
  '/custom-pages/:slug',
  optionalPreviewAuth,
  validate({ params: slugParams }),
  getCustomPageHandler
);
