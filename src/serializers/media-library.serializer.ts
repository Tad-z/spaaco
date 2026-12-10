import type {
  BrokenLinkFixResult,
  MediaBulkResult,
  MediaFolder,
  MediaReport,
} from '../types/api.js';
import type { IMediaFolder } from '../interfaces/media-folder.interface.js';
import type { ILinkReport } from '../interfaces/link-report.interface.js';
import { toMediaAdmin } from './media-admin.serializer.js';
import type { StoredMedia } from './media-admin.serializer.js';

/** The media library's folders, bulk results and report (ADR-096, ADR-097). */

export function toMediaFolder(folder: IMediaFolder & { count: number }): MediaFolder {
  return {
    id: folder._id.toHexString(),
    name: folder.name,
    parent: folder.parent ? folder.parent.toHexString() : null,
    count: folder.count,
  };
}

type BulkInput =
  | { filename: string; status: 'added'; media: StoredMedia; error: null }
  | { filename: string; status: 'failed'; media: null; error: MediaBulkResult['error'] };

export function toBulkResult(result: BulkInput): MediaBulkResult {
  return {
    filename: result.filename,
    status: result.status,
    media: result.media ? toMediaAdmin(result.media) : null,
    error: result.error,
  };
}

export function toMediaReport(
  links: ILinkReport | null,
  unused: readonly StoredMedia[]
): MediaReport {
  return {
    checkedAt: links ? links.checkedAt.toISOString() : null,
    skipped: links?.skipped ?? 0,
    brokenLinks: (links?.brokenLinks ?? []).map((link) => ({
      url: link.url,
      reason: link.reason,
      places: link.places.map((place) => ({
        collection: place.collection,
        id: place.id,
        label: place.label,
        field: place.field,
      })),
    })),
    unused: {
      count: unused.length,
      bytes: unused.reduce((sum, media) => sum + media.bytes, 0),
      items: unused.map((media) => toMediaAdmin(media)),
    },
  };
}

export const toFixResult = (result: BrokenLinkFixResult): BrokenLinkFixResult => ({ ...result });
