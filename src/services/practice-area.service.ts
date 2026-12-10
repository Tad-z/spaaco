import type { Types } from 'mongoose';
import { PracticeArea } from '../models/index.js';
import { inIdOrder } from '../helpers/id-order.helper.js';
import { NotFoundError } from '../core/errors.js';
import { listInsightsByIds, listInsightsByPracticeArea } from './insight.service.js';
import { CONTENT_LIMITS } from '../config/constants.js';
import {
  personCardPopulate,
  publishedFilter,
  publishedPopulate,
} from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import type {
  IInsightDoc,
  IPracticeAreaDetailDoc,
  IPracticeAreaRefDoc,
  IPracticeAreaWithImage,
} from '../interfaces/populated.interface.js';

export async function listPracticeAreas(
  options: PreviewOptions = {}
): Promise<IPracticeAreaWithImage[]> {
  return PracticeArea.find(publishedFilter(options))
    .populate('image')
    .sort({ order: 1, title: 1 })
    .lean<IPracticeAreaWithImage[]>();
}

/** The Home tab bar has its own order, which differs from the page (ADR-025). */
export async function listFeaturedOnHome(
  options: PreviewOptions = {}
): Promise<IPracticeAreaWithImage[]> {
  return PracticeArea.find({ ...publishedFilter(options), featuredOnHome: true })
    .populate('image')
    .sort({ homeOrder: 1, order: 1 })
    .lean<IPracticeAreaWithImage[]>();
}

/** Picked areas (Home's tabs), in the order given; drafts drop out (ADR-084). */
export async function listPracticeAreasByIds(
  ids: readonly Types.ObjectId[],
  options: PreviewOptions = {}
): Promise<IPracticeAreaWithImage[]> {
  const areas = await PracticeArea.find({ ...publishedFilter(options), _id: { $in: ids } })
    .populate('image')
    .lean<IPracticeAreaWithImage[]>();
  return inIdOrder(areas, ids);
}

/**
 * Every published area, as little as a link needs: the detail page's sidebar
 * and the People and Insights "Practice Area" dropdowns (ADR-054).
 */
export async function listPracticeAreaLinks(
  options: PreviewOptions = {}
): Promise<IPracticeAreaRefDoc[]> {
  return PracticeArea.find(publishedFilter(options))
    .select('slug title shortLabel')
    .sort({ order: 1, title: 1 })
    .lean<IPracticeAreaRefDoc[]>();
}

export interface PracticeAreaDetailSources {
  readonly area: IPracticeAreaDetailDoc;
  readonly siblings: IPracticeAreaRefDoc[];
  readonly publications: IInsightDoc[];
}

/**
 * The detail page: the area with its hero slides, industries and lead, plus
 * the sidebar and the recent publications.
 *
 * The lead and the industries go through `publishedPopulate`, so a draft
 * attorney or a draft industry drops out rather than leaking (ADR-031).
 */
export async function getPracticeAreaBySlug(
  slug: string,
  options: PreviewOptions = {}
): Promise<PracticeAreaDetailSources> {
  const area = await PracticeArea.findOne({ slug, ...publishedFilter(options) })
    .populate('image')
    .populate('heroImages')
    .populate({ ...publishedPopulate('industries', options), select: 'name slug' })
    .populate(personCardPopulate('lead', options))
    .populate(personCardPopulate('keyContacts', options))
    .lean<IPracticeAreaDetailDoc | null>();

  if (!area) throw new NotFoundError('Practice area');

  // Loaded here rather than by the controller, so the handler stays one call.
  const [siblings, pinned, latest] = await Promise.all([
    listPracticeAreaLinks(options),
    listInsightsByIds(area.pinnedPublications ?? [], options),
    listInsightsByPracticeArea(area._id, options),
  ]);

  // Pinned posts first, then the latest to fill the rest (ADR-086).
  const pinnedIds = new Set(pinned.map((insight) => String(insight._id)));
  const publications = [
    ...pinned,
    ...latest.filter((insight) => !pinnedIds.has(String(insight._id))),
  ].slice(0, CONTENT_LIMITS.recentPublications);

  return { area, siblings, publications };
}
