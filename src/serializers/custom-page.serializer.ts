import type { CustomPage } from '../types/api.js';
import type { ILibraryRefs } from '../interfaces/section-library.interface.js';
import type { ICustomPage } from '../interfaces/custom-page.interface.js';
import type { IMedia } from '../interfaces/media.interface.js';
import type { ILibrarySectionDoc } from '../interfaces/section-library.interface.js';
import { toLibrarySections } from './section-library.serializer.js';
import { toSeo } from './page.serializer.js';

export interface CustomPageSource {
  _id: { toString: () => string };
  slug: string;
  name: string;
  template: ICustomPage['template'];
  sections: ILibrarySectionDoc[];
  seo: { title?: string | null; description?: string | null; ogImage?: IMedia | null };
}

/** A custom page as the site renders it (ADR-103). */
export const toCustomPage = (page: CustomPageSource, refs: ILibraryRefs): CustomPage => ({
  id: page._id.toString(),
  slug: page.slug,
  name: page.name,
  template: page.template,
  sections: toLibrarySections(page.sections, refs),
  seo: toSeo(page.seo),
});
