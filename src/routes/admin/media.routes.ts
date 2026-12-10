import { Router } from 'express';
import {
  deleteMediaHandler,
  getMediaHandler,
  listMediaHandler,
  replaceMediaFileHandler,
  updateMediaHandler,
  uploadMediaHandler,
} from '../../controllers/admin/media.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { bulkUpload, imageUpload } from '../../middlewares/upload.middleware.js';
import { ifMatch } from '../../middlewares/if-match.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  bulkUploadHandler,
  createFolderHandler,
  fixLinkHandler,
  getReportHandler,
  listFoldersHandler,
  trashMediaHandler,
} from '../../controllers/admin/media-library.controller.js';
import {
  bulkUploadBody,
  createFolderBody,
  fixLinkBody,
  listMediaQuery,
  trashMediaBody,
  updateMediaBody,
  uploadMediaBody,
} from '../../validators/media.validator.js';

/**
 * The media library — images and PDF documents — under `/admin/media`.
 *
 * `media_library` (ADR-079).
 *
 * On the two multipart routes `imageUpload` runs *before* `validate`, because
 * until multer has parsed the request there is no body to validate.
 */
export const adminMediaRoutes: Router = Router();

const guards = [noStore, requireAuth(), requirePermission('media_library')] as const;

adminMediaRoutes.get('/media', ...guards, validate({ query: listMediaQuery }), listMediaHandler);

adminMediaRoutes.post(
  '/media',
  ...guards,
  imageUpload(),
  validate({ body: uploadMediaBody }),
  uploadMediaHandler
);

// Folders, bulk work and the report (ADR-096, ADR-097). Registered before
// `/media/:id`, which would otherwise take `folders` for an id.
adminMediaRoutes.get('/media/folders', ...guards, listFoldersHandler);
adminMediaRoutes.post(
  '/media/folders',
  ...guards,
  validate({ body: createFolderBody }),
  createFolderHandler
);
adminMediaRoutes.post(
  '/media/bulk',
  ...guards,
  bulkUpload(),
  validate({ body: bulkUploadBody }),
  bulkUploadHandler
);
adminMediaRoutes.post(
  '/media/trash',
  ...guards,
  validate({ body: trashMediaBody }),
  trashMediaHandler
);
adminMediaRoutes.get('/media/report', ...guards, getReportHandler);
adminMediaRoutes.post(
  '/media/report/fix-link',
  ...guards,
  validate({ body: fixLinkBody }),
  fixLinkHandler
);

adminMediaRoutes.get('/media/:id', ...guards, validate({ params: idParams }), getMediaHandler);

adminMediaRoutes.patch(
  '/media/:id',
  ...guards,
  ifMatch,
  validate({ params: idParams, body: updateMediaBody }),
  updateMediaHandler
);

adminMediaRoutes.put(
  '/media/:id/file',
  ...guards,
  ifMatch,
  validate({ params: idParams }),
  imageUpload(),
  replaceMediaFileHandler
);

adminMediaRoutes.delete(
  '/media/:id',
  ...guards,
  validate({ params: idParams }),
  deleteMediaHandler
);
