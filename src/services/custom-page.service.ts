import type { Types } from 'mongoose';
import { CustomPage } from '../models/index.js';
import { ConflictError, NotFoundError } from '../core/errors.js';
import { publicPathFor } from '../helpers/redirect-path.helper.js';
import { publishedFilter } from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import type { ICustomPage } from '../interfaces/custom-page.interface.js';
import type { IMedia } from '../interfaces/media.interface.js';
import type { ILibraryRefs, ILibrarySectionDoc } from '../interfaces/section-library.interface.js';
import { LIBRARY_MEDIA_PATHS, loadLibraryRefs } from './section-library.service.js';
import { getContent } from './content.service.js';
import type { ActorContext, ContentDoc } from './content.service.js';
import { unpublishContent } from './content-draft.service.js';
import { redirectOnRename } from './redirect.service.js';

/** A custom page with its media populated, as the public serializer reads it (ADR-103). */
export type CustomPageDoc = Omit<ICustomPage, 'sections' | 'seo'> & {
  _id: Types.ObjectId;
  sections: ILibrarySectionDoc[];
  seo: Omit<ICustomPage['seo'], 'ogImage'> & { ogImage?: IMedia | null };
};

export async function getCustomPage(
  slug: string,
  options: PreviewOptions = {}
): Promise<{ page: CustomPageDoc; refs: ILibraryRefs }> {
  let query = CustomPage.findOne({ ...publishedFilter(options), slug });
  for (const path of [...LIBRARY_MEDIA_PATHS, 'seo.ogImage']) query = query.populate(path);

  const page = await query.lean<CustomPageDoc | null>();
  if (!page) throw new NotFoundError('Page');

  return { page, refs: await loadLibraryRefs(page.sections, options) };
}

/**
 * Unpublish a live custom page (X3): it leaves the site and its menu at once;
 * its address goes to `redirectTo`, or nowhere. Publishing it again drops the
 * redirect (the generic publish clears an automatic one).
 */
export async function archiveCustomPage(
  id: string,
  redirectTo: string | null,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const live = await getContent('custom-pages', id);
  if (live.status !== 'published') throw new ConflictError('Only a live page is unpublished');

  const archived = await unpublishContent('custom-pages', id, context);
  const from = publicPathFor('custom-pages', live.slug);
  if (from !== null && redirectTo !== null) await redirectOnRename(from, redirectTo, context);

  return archived;
}
