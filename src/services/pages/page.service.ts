import { Office, Page, PracticeArea, Settings } from '../../models/index.js';
import { NotFoundError } from '../../core/errors.js';
import {
  personCardFields,
  publishedFilter,
  publishedPopulate,
} from '../../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../../helpers/published-filter.helper.js';
import type { PageKey } from '../../types/api.js';
import {
  listFeaturedOnHome,
  listPracticeAreaLinks,
  listPracticeAreas,
  listPracticeAreasByIds,
} from '../practice-area.service.js';
import { listLeadership, listPeopleByIds } from '../person.service.js';
import {
  listFeaturedInsights,
  listInsightsByIds,
  listLatestInsights,
  listShownOnHome,
  nextHomeEvent,
} from '../insight.service.js';
import { listMenuCategories } from '../insight-category.service.js';
import { listOffices } from '../office.service.js';
import { listJobs } from '../job.service.js';
import { listAwardsByIds, listDirectories, listFeaturedAwards } from '../recognition.service.js';
import { homeFeaturedStory, loadResponsibleBusiness } from '../story.service.js';
import { CONTENT_LIMITS } from '../../config/constants.js';
import { LIBRARY_MEDIA_PATHS, loadLibraryRefs } from '../section-library.service.js';
import type {
  IAwardDoc,
  IInsightDoc,
  IJobDoc,
  IOfficeWithPhoto,
  IPageDoc,
  IPageSources,
  IPersonWithPhoto,
  IPracticeAreaRefDoc,
  IPracticeAreaWithImage,
  IRecognitionDirectoryListDoc,
} from '../../interfaces/populated.interface.js';
import type { IContactEntry } from '../../interfaces/settings.interface.js';

/**
 * Composes a page: the stored document plus every collection it embeds, so the
 * frontend renders a page from one request.
 *
 * The composers themselves live in `serializers/pages.serializer.ts`; this
 * only fetches.
 */

/** Every media reference a page document can hold, single or array. */
const POPULATE_PATHS = [
  'hero.images',
  'hero.slides.image',
  'eventFeature.flyer',
  'seo.ogImage',
  'videoShowcase.poster',
  'recognitionSection.image',
  'whyChooseUs.image',
  'story.profileDownload.document',
  'missionSection.image',
  'principles.image',
  'awardsList.image',
  'csrBanner.images',
  'images',
  ...LIBRARY_MEDIA_PATHS,
] as const;

const none = <T>(): Promise<T[]> => Promise.resolve([]);

/** The settings contact directory, for Our Offices' general contacts (ADR-101). */
const contactDirectoryOf = async (): Promise<IContactEntry[]> =>
  (
    await Settings.findOne({ key: 'site' })
      .select('contactDirectory')
      .lean<{ contactDirectory?: IContactEntry[] } | null>()
  )?.contactDirectory ?? [];

/**
 * Home's picked lists (ADR-084). Each falls back to the old flag-based list
 * until the editor picks, so a Home page saved before ADR-084 reads the same.
 */
const homeAreas = (page: IPageDoc, options: PreviewOptions): Promise<IPracticeAreaWithImage[]> => {
  const ids = page.practiceSection?.areas;
  return ids ? listPracticeAreasByIds(ids, options) : listFeaturedOnHome(options);
};

const homePeople = (page: IPageDoc, options: PreviewOptions): Promise<IPersonWithPhoto[]> => {
  const ids = page.leadershipSection?.people;
  return ids ? listPeopleByIds(ids, options) : listLeadership(options);
};

const homeBadges = (page: IPageDoc, options: PreviewOptions): Promise<IAwardDoc[]> => {
  const ids = page.recognitionSection?.badges;
  return ids ? listAwardsByIds(ids, options) : listFeaturedAwards(options);
};

const HOME_PUBLICATIONS_MAX = 6;

/**
 * Recent Publications: posts ticked "Show on Home" first (ADR-133), then the
 * picked or latest ones, each post once, at most six.
 */
const homePublications = async (
  page: IPageDoc,
  options: PreviewOptions
): Promise<IInsightDoc[]> => {
  const section = page.insightsSection;
  const count = section?.count ?? CONTENT_LIMITS.homeLatestInsights;
  const [shown, rest] = await Promise.all([
    listShownOnHome(options, count),
    section?.mode === 'pick'
      ? listInsightsByIds(section.pinned ?? [], options)
      : listLatestInsights(options, count, section?.categories ?? []),
  ]);
  const seen = new Set(shown.map((post) => post._id.toHexString()));
  const merged = [...shown, ...rest.filter((post) => !seen.has(post._id.toHexString()))];
  // The contract's ceiling for a picked list; latest keeps its own count.
  return merged.slice(0, section?.mode === 'pick' ? HOME_PUBLICATIONS_MAX : count);
};

/** The Insights carousel: picked posts, the latest three, or the flagged ones (ADR-094). */
const featuredPosts = (page: IPageDoc, options: PreviewOptions): Promise<IInsightDoc[]> => {
  const carousel = page.featuredCarousel;
  if (carousel?.mode === 'pick') return listInsightsByIds(carousel.posts.slice(0, 3), options);
  if (carousel?.mode === 'latest') {
    return listLatestInsights(options, CONTENT_LIMITS.featuredInsights);
  }
  return listFeaturedInsights(options);
};

/**
 * Load only what the key renders.
 *
 * The FAQ page needs nothing beyond its own document, and paying for every
 * collection query to serve it would be wasteful on every request.
 */
async function loadFor(
  key: PageKey,
  page: IPageDoc,
  options: PreviewOptions
): Promise<IPageSources> {
  const needsCounts = key === 'about';

  const [
    practiceAreas,
    filterAreas,
    leadership,
    insights,
    awards,
    directories,
    offices,
    jobs,
    officeCount,
    practiceAreaCount,
    categories,
    contactDirectory,
    library,
    upcomingEvent,
  ] = await Promise.all([
    key === 'home'
      ? homeAreas(page, options)
      : key === 'practice-areas'
        ? listPracticeAreas(options)
        : none<IPracticeAreaWithImage>(),
    key === 'people' || key === 'insights'
      ? listPracticeAreaLinks(options)
      : none<IPracticeAreaRefDoc>(),
    key === 'home' ? homePeople(page, options) : none<IPersonWithPhoto>(),
    key === 'home'
      ? homePublications(page, options)
      : key === 'insights'
        ? featuredPosts(page, options)
        : none<IInsightDoc>(),
    key === 'home' ? homeBadges(page, options) : none<IAwardDoc>(),
    key === 'about' ? listDirectories(options) : none<IRecognitionDirectoryListDoc>(),
    key === 'offices' ? listOffices(options) : none<IOfficeWithPhoto>(),
    key === 'careers' ? listJobs(options) : none<IJobDoc>(),
    needsCounts ? Office.countDocuments(publishedFilter(options)) : Promise.resolve(0),
    needsCounts ? PracticeArea.countDocuments(publishedFilter(options)) : Promise.resolve(0),
    key === 'insights' ? listMenuCategories() : Promise.resolve([]),
    key === 'offices' ? contactDirectoryOf() : none<IContactEntry>(),
    loadLibraryRefs(page.sections, options),
    key === 'home' ? nextHomeEvent(options) : Promise.resolve(null),
  ]);

  // Responsible Business lists and totals its stories; Home may show the featured one (ADR-123).
  const [responsibleBusiness, homeStory] = await Promise.all([
    key === 'responsible-business'
      ? loadResponsibleBusiness(page, options)
      : Promise.resolve(undefined),
    key === 'home' ? homeFeaturedStory(options) : Promise.resolve(undefined),
  ]);

  return {
    page,
    practiceAreas,
    filterAreas,
    leadership,
    insights,
    upcomingEvent,
    awards,
    directories,
    offices,
    contactDirectory,
    jobs,
    categories,
    library,
    counts: { officeCount, practiceAreaCount },
    ...(responsibleBusiness === undefined ? {} : { responsibleBusiness }),
    ...(homeStory === undefined ? {} : { homeStory }),
    now: new Date(),
  };
}

/** The stored page with its media and quoted person populated. */
export async function findPageDoc(key: PageKey, options: PreviewOptions = {}): Promise<IPageDoc> {
  let query = Page.findOne({ key });

  for (const path of POPULATE_PATHS) query = query.populate(path);
  query = query.populate({
    ...publishedPopulate('story.quotePerson', options),
    populate: personCardFields(options),
  });

  const page = await query.lean<IPageDoc | null>();
  if (!page) throw new NotFoundError('Page');

  return page;
}

export async function getPageSources(
  key: PageKey,
  options: PreviewOptions = {}
): Promise<IPageSources> {
  // A page document has no status of its own: it exists or it does not. What
  // `preview` governs is the collections it embeds.
  return loadFor(key, await findPageDoc(key, options), options);
}
