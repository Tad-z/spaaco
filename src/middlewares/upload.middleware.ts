import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { MulterError } from 'multer';
import { UPLOAD_LIMITS } from '../config/constants.js';
import { PayloadTooLargeError, ValidationError } from '../core/errors.js';
import { namedHandler } from '../helpers/named-handler.helper.js';

/**
 * One file, in memory, for the media library: an image, a PDF document or an
 * MP4 video.
 *
 * The limit is the largest, video one, because multer cannot know the kind
 * before it has read the body; the service holds images and documents to their
 * own, smaller ceilings (ADR-053, ADR-072).
 *
 * Memory storage rather than a temp file: the service needs the bytes anyway
 * to sniff the type and read the dimensions, and nothing untrusted is ever
 * written to disk before it has been accepted.
 *
 * No `fileFilter` here. The only trustworthy check is on the bytes, which
 * multer cannot see, so filtering on the declared type would look like
 * security while proving nothing.
 */

const single = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: UPLOAD_LIMITS.videoMaxBytes,
    files: 1,
    // Bounded like the CV form: this route needs auth, but an unbounded field
    // count is a memory problem whoever sends it.
    fields: 16,
    parts: 20,
    fieldSize: 8 * 1024,
  },
}).single('file');

const many = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: UPLOAD_LIMITS.videoMaxBytes,
    files: UPLOAD_LIMITS.bulkMaxFiles,
    fields: 40,
    parts: UPLOAD_LIMITS.bulkMaxFiles + 40,
    fieldSize: 8 * 1024,
  },
}).array('files', UPLOAD_LIMITS.bulkMaxFiles);

const MB = (bytes: number): string => String(Math.round(bytes / (1024 * 1024)));

/** Multer's own errors, mapped to the contract's codes. */
function multerErrors(error: unknown, next: NextFunction): boolean {
  if (error instanceof MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      next(
        new PayloadTooLargeError(
          `The file must be ${MB(UPLOAD_LIMITS.videoMaxBytes)} MB or smaller.`
        )
      );
      return true;
    }

    next(
      new ValidationError(error.message, [{ path: error.field ?? 'file', message: error.code }])
    );
    return true;
  }

  if (error !== undefined && error !== null) {
    next(error);
    return true;
  }

  return false;
}

/**
 * Several files for a bulk upload (ADR-096), in memory like one.
 *
 * Multer bounds each file and the count, not their sum, so the request's
 * declared size is checked first: 25 files of 50 MB held at once would be
 * more memory than the host has. A request that does not declare its size is
 * refused, since browsers always do for a form upload.
 */
export function bulkUpload(): RequestHandler {
  const handler: RequestHandler = (req: Request, res: Response, next: NextFunction): void => {
    const declared = Number(req.headers['content-length']);
    if (!Number.isFinite(declared) || declared <= 0) {
      next(
        new ValidationError('A bulk upload must declare its size', [
          { path: 'Content-Length', message: 'required' },
        ])
      );
      return;
    }
    if (declared > UPLOAD_LIMITS.bulkMaxBytes) {
      next(
        new PayloadTooLargeError(
          `One bulk upload can be at most ${MB(UPLOAD_LIMITS.bulkMaxBytes)} MB. Send the files in smaller groups.`
        )
      );
      return;
    }

    many(req, res, (error: unknown) => {
      if (multerErrors(error, next)) return;

      if (!Array.isArray(req.files) || req.files.length === 0) {
        next(
          new ValidationError('Choose at least one file', [{ path: 'files', message: 'required' }])
        );
        return;
      }

      next();
    });
  };

  return namedHandler('bulkUpload', handler);
}

/** One file, for an upload or a replacement. */
export function imageUpload(): RequestHandler {
  const handler: RequestHandler = (req: Request, res: Response, next: NextFunction): void => {
    single(req, res, (error: unknown) => {
      if (multerErrors(error, next)) return;

      if (req.file === undefined) {
        next(new ValidationError('A file is required', [{ path: 'file', message: 'required' }]));
        return;
      }

      next();
    });
  };

  return namedHandler('imageUpload', handler);
}
