import { Faq } from '../models/index.js';
import { publishedFilter } from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import { listPeopleByIds } from './person.service.js';
import type {
  ILibraryRefs,
  ILibrarySection,
  ILibrarySectionDoc,
} from '../interfaces/section-library.interface.js';

/**
 * What the section library (ADR-103) needs beyond its own document: the
 * media its sections hold, populated by these paths, and the people and FAQs
 * they pick, loaded here.
 */
export const LIBRARY_MEDIA_PATHS = [
  'sections.image',
  'sections.images',
  'sections.video',
  'sections.poster',
  'sections.speakers.photo',
  'sections.logos.image',
] as const;

type AnySection = Pick<ILibrarySection | ILibrarySectionDoc, 'speakers' | 'faqs'>;

export async function loadLibraryRefs(
  sections: readonly AnySection[] | undefined,
  options: PreviewOptions = {}
): Promise<ILibraryRefs> {
  const personIds = (sections ?? []).flatMap((section) =>
    (section.speakers ?? []).flatMap((speaker) => (speaker.person ? [speaker.person] : []))
  );
  const faqIds = (sections ?? []).flatMap((section) => section.faqs ?? []);

  const [people, faqs] = await Promise.all([
    personIds.length > 0 ? listPeopleByIds(personIds, options) : Promise.resolve([]),
    faqIds.length > 0
      ? Faq.find({ ...publishedFilter(options), _id: { $in: faqIds } })
          .select('question answer showOn')
          .lean<ILibraryRefs['faqs']>()
      : Promise.resolve([]),
  ]);

  return { people, faqs };
}
