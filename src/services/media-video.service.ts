import { UPLOAD_LIMITS } from '../config/constants.js';
import {
  FileRejectedError,
  PayloadTooLargeError,
  UnsupportedMediaTypeError,
} from '../core/errors.js';
import { MP4_MIME, sniffVideoType } from '../helpers/video-type.helper.js';
import { publicStorage } from '../integrations/storage/public/index.js';
import { scanFile } from './virus-scan.service.js';
import type { StoredVideo } from '../interfaces/integrations/storage.interface.js';

/**
 * Videos for the media library (ADR-072), kept apart from `media.service.ts`,
 * which owns the record; this file owns only "is this an MP4 we accept, and
 * where did it go".
 *
 * The checks run in the same order as a document's: the bytes, then the size,
 * then the virus scan, and only then the upload. A video is served at a public
 * URL to every visitor, so it is scanned like any other public file (ADR-041).
 */

/** The size limit, as the message says it. */
const LIMIT_MB = String(UPLOAD_LIMITS.videoMaxBytes / (1024 * 1024));

export async function storeVideo(
  buffer: Buffer,
  originalFilename: string
): Promise<{ stored: StoredVideo; mimeType: typeof MP4_MIME }> {
  if (sniffVideoType(buffer) !== MP4_MIME) {
    throw new UnsupportedMediaTypeError(
      'Upload an MP4 video. Other video formats are not accepted.'
    );
  }

  if (buffer.byteLength > UPLOAD_LIMITS.videoMaxBytes) {
    throw new PayloadTooLargeError(`The video must be ${LIMIT_MB} MB or smaller.`);
  }

  if ((await scanFile(buffer)) === 'infected') {
    throw new FileRejectedError('That video did not pass the security scan.');
  }

  const stored = await publicStorage().putVideo({ buffer, originalFilename });
  return { stored, mimeType: MP4_MIME };
}
