import type { Types } from 'mongoose';
import { GENERIC_INTERNAL_RESPONSE, isAppError, ValidationError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { PDF_MIME, sniffDocumentType } from '../helpers/document-type.helper.js';
import { MP4_MIME, sniffVideoType } from '../helpers/video-type.helper.js';
import { deleteMedia, uploadMedia } from './media.service.js';
import { assertFolder } from './media-folder.service.js';
import type { MediaDoc } from './media.service.js';
import type { ErrorCode, MediaKind } from '../types/api.js';

/**
 * Many files at once (ADR-096, ADR-097): bulk upload and bulk "Move to Trash".
 *
 * Each file is handled exactly as its single-file route would handle it, and
 * one file's refusal is its own result rather than the batch's failure — the
 * design lists a HEIC photo as "not supported" while the other 23 go in.
 */

export interface BulkFile {
  readonly buffer: Buffer;
  readonly originalFilename: string;
}

export interface BulkUploadOptions {
  readonly alt?: string;
  readonly folder?: string;
  readonly tags?: readonly string[];
}

export type BulkResult =
  | { filename: string; status: 'added'; media: MediaDoc; error: null }
  | {
      filename: string;
      status: 'failed';
      media: null;
      error: { code: ErrorCode; message: string };
    };

/** The kind a file's bytes say it is; anything not a PDF or MP4 tries the image path. */
function kindOf(buffer: Buffer): MediaKind {
  if (sniffVideoType(buffer) === MP4_MIME) return 'video';
  if (sniffDocumentType(buffer) === PDF_MIME) return 'document';
  return 'image';
}

/** A document's link text from its file name: `firm-profile_2026.pdf` → "firm profile 2026". */
const titleFrom = (filename: string): string =>
  filename
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .slice(0, 200) || 'Document';

/** What a refused file says: its own error, or the generic one for a fault of ours. */
function failure(error: unknown, filename: string): { code: ErrorCode; message: string } {
  if (isAppError(error) && error.statusCode < 500) {
    return { code: error.code, message: error.message };
  }
  logger.error({ err: error, filename }, 'a file in a bulk upload could not be stored');
  return { ...GENERIC_INTERNAL_RESPONSE.error };
}

export async function bulkUpload(
  files: readonly BulkFile[],
  options: BulkUploadOptions,
  context: { actorId?: Types.ObjectId } = {}
): Promise<BulkResult[]> {
  // Checked once, so a missing folder is one 400 rather than 25 failures.
  await assertFolder(options.folder);

  const results: BulkResult[] = [];
  // One at a time: each file can mean a Cloudinary upload and a virus scan,
  // and the batch is already bounded at 25.
  for (const file of files) {
    const filename = file.originalFilename;
    try {
      const kind = kindOf(file.buffer);
      if (kind !== 'document' && options.alt === undefined) {
        throw new ValidationError('Add alt text for the photos and videos in this upload', [
          { path: 'alt', message: 'required' },
        ]);
      }

      const media = await uploadMedia(
        {
          kind,
          buffer: file.buffer,
          originalFilename: filename,
          alt: kind === 'document' ? null : (options.alt ?? null),
          title: kind === 'document' ? titleFrom(filename) : null,
          folder: options.folder ?? null,
          tags: options.tags ?? [],
        },
        context
      );
      results.push({ filename, status: 'added', media, error: null });
    } catch (error) {
      results.push({ filename, status: 'failed', media: null, error: failure(error, filename) });
    }
  }

  return results;
}

/**
 * Move a selection to Trash, each like `DELETE /media/:id`: a file still in
 * use, or already gone, is skipped with the reason.
 */
export async function trashMany(
  ids: readonly string[],
  context: { actorId?: Types.ObjectId } = {}
): Promise<{ trashed: string[]; skipped: { id: string; message: string }[] }> {
  const trashed: string[] = [];
  const skipped: { id: string; message: string }[] = [];

  for (const id of new Set(ids)) {
    try {
      await deleteMedia(id, context);
      trashed.push(id);
    } catch (error) {
      if (!isAppError(error) || error.statusCode >= 500) throw error;
      const where = (error.details ?? []).map((detail) => detail.message).join('; ');
      skipped.push({
        id,
        message: error.code === 'NOT_FOUND' ? 'already gone' : `still used by ${where}`,
      });
    }
  }

  return { trashed, skipped };
}
