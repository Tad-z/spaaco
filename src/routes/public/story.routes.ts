import { Router } from 'express';
import { getStoryHandler, listStoriesHandler } from '../../controllers/public/story.controller.js';
import { optionalPreviewAuth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { slugParams } from '../../validators/common.validator.js';
import { listStoriesQuery } from '../../validators/story.validator.js';

export const storyRoutes: Router = Router();

storyRoutes.get(
  '/stories',
  optionalPreviewAuth,
  validate({ query: listStoriesQuery }),
  listStoriesHandler
);

storyRoutes.get(
  '/stories/:slug',
  optionalPreviewAuth,
  validate({ params: slugParams }),
  getStoryHandler
);
