import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import { listUnusedMedia } from '../../services/media.service.js';
import { createFolder, listFolders } from '../../services/media-folder.service.js';
import { bulkUpload, trashMany } from '../../services/media-bulk.service.js';
import { fixBrokenLink, getLinkReport, linkedUrls } from '../../services/link-report.service.js';
import {
  toBulkResult,
  toFixResult,
  toMediaFolder,
  toMediaReport,
} from '../../serializers/media-library.serializer.js';
import { readBody } from '../../middlewares/validate.middleware.js';
import {
  bulkUploadBody,
  createFolderBody,
  fixLinkBody,
  trashMediaBody,
} from '../../validators/media.validator.js';

/**
 * The media library's folders, bulk upload, bulk Trash and the broken and
 * unused report (ADR-096, ADR-097). The single-file routes are in
 * `media.controller.ts`.
 */

const actorContext = (req: Request): { actorId: Types.ObjectId } => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

export async function listFoldersHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: (await listFolders()).map(toMediaFolder) });
}

export async function createFolderHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, createFolderBody);
  const folder = await createFolder(body, actorContext(req));
  res.status(201).json({ data: toMediaFolder(folder) });
}

export async function bulkUploadHandler(req: Request, res: Response): Promise<void> {
  const fields = readBody(req, bulkUploadBody);
  // `bulkUpload` has refused a request without files.
  const files = Array.isArray(req.files) ? req.files : [];

  const results = await bulkUpload(
    files.map((file) => ({ buffer: file.buffer, originalFilename: file.originalname })),
    fields,
    actorContext(req)
  );

  res.json({ data: results.map(toBulkResult) });
}

export async function trashMediaHandler(req: Request, res: Response): Promise<void> {
  const { ids } = readBody(req, trashMediaBody);
  res.json({ data: await trashMany(ids, actorContext(req)) });
}

export async function getReportHandler(_req: Request, res: Response): Promise<void> {
  const [links, unused, linked] = await Promise.all([
    getLinkReport(),
    listUnusedMedia(),
    linkedUrls(),
  ]);
  res.json({
    data: toMediaReport(
      links,
      unused.filter((media) => !linked.has(media.url))
    ),
  });
}

export async function fixLinkHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, fixLinkBody);
  res.json({ data: toFixResult(await fixBrokenLink(body, actorContext(req))) });
}
