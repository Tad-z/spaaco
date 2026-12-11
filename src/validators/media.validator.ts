import { z } from 'zod';
import { MEDIA_LIBRARY, PAGINATION } from '../config/constants.js';
import { MEDIA_KINDS } from '../constants/enums.js';
import { objectId } from './common.validator.js';

/**
 * Media library requests.
 *
 * The file itself is not validated here — multer has already parsed it and the
 * service checks its bytes. These cover the fields around it, which arrive as
 * multipart strings on upload and as JSON on a metadata edit.
 */

const alt = z
  .string()
  .trim()
  .min(1, 'alt text is required, so the site stays usable with a screen reader')
  .max(300);

const title = z.string().trim().max(200);

const coordinate = z.coerce.number().min(0).max(1);

export const focalPoint = z.object({ x: coordinate, y: coordinate }).strict();

/**
 * Tags (ADR-096): trimmed, and a second spelling of the same tag in another
 * case is dropped. A multipart field sent once arrives as a string, sent
 * several times as an array; both are accepted.
 */
export const mediaTags = z
  .preprocess(
    (value) => (typeof value === 'string' ? [value] : value),
    z.array(z.string().trim().min(1).max(MEDIA_LIBRARY.tagMax)).max(MEDIA_LIBRARY.tagsPerFile)
  )
  .transform((tags) => {
    const seen = new Set<string>();
    return tags.filter((tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

/** Where a file goes in the library, on any upload. */
const filing = { folder: objectId.optional(), tags: mediaTags.optional() };

/**
 * Multipart fields are always strings. An image needs `alt`; a document needs
 * `title`, its link text, and takes no alt (ADR-053). Checked here rather than
 * in the service, so the editor gets the field path back.
 */
export const uploadMediaBody = z
  .object({
    kind: z.enum(MEDIA_KINDS.values).default('image'),
    alt: alt.optional(),
    title: title.optional(),
    ...filing,
  })
  .strict()
  .superRefine((value, ctx) => {
    // A clip needs a description as much as a picture does (ADR-072).
    if ((value.kind === 'image' || value.kind === 'video') && value.alt === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['alt'],
        message: 'alt text is required, so the site stays usable with a screen reader',
      });
    }
    if (value.kind === 'document') {
      if (value.title === undefined || value.title === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['title'],
          message: 'a document needs a title, which is its link text',
        });
      }
      if (value.alt !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['alt'],
          message: 'a document has no alt text; give it a title instead',
        });
      }
    }
  });

export const updateMediaBody = z
  .object({
    alt: alt.optional(),
    title: title.nullable().optional(),
    folder: objectId.nullable().optional(),
    tags: mediaTags.optional(),
    focalPoint: focalPoint.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'at least one field is required',
  });

export const listMediaQuery = z
  .object({
    q: z.string().trim().max(120).optional(),
    kind: z.enum(MEDIA_KINDS.values).optional(),
    folder: objectId.optional(),
    tag: z.string().trim().min(1).max(MEDIA_LIBRARY.tagMax).optional(),
    untagged: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    // `?unused=true` only: the absence of the flag means "everything".
    unused: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
    sort: z.enum(['newest', 'oldest']).default('newest'),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .min(1)
      .max(PAGINATION.maxPageSize)
      .default(PAGINATION.mediaPageSize),
  })
  .strict();

/** A bulk upload's shared fields (ADR-096); the files are multer's. */
export const bulkUploadBody = z.object({ alt: alt.optional(), ...filing }).strict();

export const createFolderBody = z
  .object({
    name: z.string().trim().min(1).max(MEDIA_LIBRARY.folderNameMax),
    parent: objectId.nullable().optional(),
  })
  .strict();

export const trashMediaBody = z
  .object({ ids: z.array(objectId).min(1).max(MEDIA_LIBRARY.bulkTrashMax) })
  .strict();

/** Point a broken link somewhere else (ADR-097): a library file or an address. */
export const fixLinkBody = z
  .object({
    url: z.string().trim().min(1).max(2048),
    mediaId: objectId.optional(),
    to: z.string().trim().min(1).max(2048).optional(),
    // "Remove the link from all N places" (D4, ADR-135).
    remove: z.literal(true).optional(),
    redirect: z.boolean().default(false),
  })
  .strict()
  .refine(
    (value) =>
      [value.mediaId, value.to, value.remove].filter((given) => given !== undefined).length === 1,
    { message: 'give exactly one of mediaId, to and remove', path: ['to'] }
  )
  .refine((value) => value.remove !== true || !value.redirect, {
    message: 'a removed link has nowhere to redirect to',
    path: ['redirect'],
  });

export type UploadMediaBody = z.infer<typeof uploadMediaBody>;
export type UpdateMediaBody = z.infer<typeof updateMediaBody>;
export type ListMediaQuery = z.infer<typeof listMediaQuery>;
export type BulkUploadBody = z.infer<typeof bulkUploadBody>;
export type FixLinkBody = z.infer<typeof fixLinkBody>;
