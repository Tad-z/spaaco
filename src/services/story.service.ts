import type { Types } from 'mongoose';
import { Cause, Page, Partner, ProBonoHighlight, Story } from '../models/index.js';
import { NotFoundError } from '../core/errors.js';
import {
  personCardPopulate,
  publishedFilter,
  publishedPopulate,
} from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import { toSkip } from '../helpers/pagination.helper.js';
import type {
  ICauseDoc,
  IPageDoc,
  IPartnerDoc,
  IProBonoDoc,
  IResponsibleBusinessSources,
  IStoryCardDoc,
  IStoryDetailDoc,
} from '../interfaces/populated.interface.js';

/**
 * Responsible Business on the public site (ADR-121 to ADR-123): the stories,
 * their causes and partners, the pro bono highlights and the impact totals.
 */

export interface ListStoriesOptions extends PreviewOptions {
  /** A cause's slug. */
  readonly cause?: string;
  readonly year?: number;
  readonly page: number;
  readonly pageSize: number;
}

/** Newest first by the day it happened; undated stories last. */
const NEWEST = { startDate: -1, publishedAt: -1, _id: -1 } as const;

/** What a card needs: not the write-up, and only the first photo (the fallback cover). */
const CARD_FIELDS = 'slug title startDate endDate location summary causes coverImage gallery';

interface Window {
  readonly skip?: number;
  readonly limit?: number;
}

/** Story cards matching `filter`, newest first. */
function findCards(
  filter: Record<string, unknown>,
  options: PreviewOptions,
  window: Window = {}
): Promise<IStoryCardDoc[]> {
  return Story.find(filter)
    .select(CARD_FIELDS)
    .slice('gallery', 1)
    .populate({ ...publishedPopulate('causes', options), select: 'slug name icon description' })
    .populate('coverImage')
    .populate('gallery.image')
    .sort(NEWEST)
    .skip(window.skip ?? 0)
    .limit(window.limit ?? 0)
    .lean<IStoryCardDoc[]>()
    .exec();
}

export async function listStories(
  options: ListStoriesOptions
): Promise<{ items: IStoryCardDoc[]; total: number }> {
  const filter: Record<string, unknown> = publishedFilter(options);

  if (options.cause !== undefined) {
    const cause = await Cause.findOne({ slug: options.cause, ...publishedFilter(options) })
      .select('_id')
      .lean<{ _id: Types.ObjectId } | null>();
    // An unknown cause lists nothing rather than everything.
    if (!cause) return { items: [], total: 0 };
    filter.causes = cause._id;
  }

  if (options.year !== undefined) {
    filter.startDate = {
      $gte: new Date(Date.UTC(options.year, 0, 1)),
      $lt: new Date(Date.UTC(options.year + 1, 0, 1)),
    };
  }

  const [items, total] = await Promise.all([
    findCards(filter, options, {
      skip: toSkip(options.page, options.pageSize),
      limit: options.pageSize,
    }),
    Story.countDocuments(filter),
  ]);

  return { items, total };
}

export async function getStoryBySlug(
  slug: string,
  options: PreviewOptions = {}
): Promise<IStoryDetailDoc> {
  const story = await Story.findOne({ slug, ...publishedFilter(options) })
    .populate({ ...publishedPopulate('causes', options), select: 'slug name icon description' })
    .populate({ ...publishedPopulate('partners', options), populate: [{ path: 'logo' }] })
    .populate(personCardPopulate('people', options))
    .populate('coverImage')
    .populate('gallery.image')
    .populate('videos.video')
    .populate('videos.poster')
    .populate('downloads.document')
    .populate('seo.ogImage')
    .lean<IStoryDetailDoc | null>();

  if (!story) throw new NotFoundError('Story');
  return story;
}

/** The stories a person was involved in: Community on their profile (ADR-121). */
export async function listStoriesForPerson(
  person: Types.ObjectId,
  options: PreviewOptions = {}
): Promise<IStoryCardDoc[]> {
  return findCards({ ...publishedFilter(options), people: person }, options, { limit: 12 });
}

async function storyCard(
  id: Types.ObjectId | null | undefined,
  options: PreviewOptions
): Promise<IStoryCardDoc | null> {
  if (!id) return null;
  const [card] = await findCards({ ...publishedFilter(options), _id: id }, options, { limit: 1 });
  return card ?? null;
}

/**
 * Each measure's total over the live stories: figures with the same label add
 * up (ADR-123). A measure no story reports totals 0.
 */
export async function impactTotals(
  measures: readonly string[],
  options: PreviewOptions = {}
): Promise<{ label: string; total: number }[]> {
  if (measures.length === 0) return [];

  const sums = await Story.aggregate<{ _id: string; total: number }>([
    { $match: publishedFilter(options) },
    { $unwind: '$impact' },
    { $match: { 'impact.label': { $in: [...measures] } } },
    { $group: { _id: '$impact.label', total: { $sum: '$impact.value' } } },
  ]);
  const byLabel = new Map(sums.map((sum) => [sum._id, sum.total]));

  return measures.map((label) => ({ label, total: byLabel.get(label) ?? 0 }));
}

/** Everything the landing lists besides its own fields. */
export async function loadResponsibleBusiness(
  page: IPageDoc,
  options: PreviewOptions = {}
): Promise<IResponsibleBusinessSources> {
  const published = publishedFilter(options);
  const byOrder = { order: 1, createdAt: 1 } as const;

  const [featuredStory, causes, partners, proBono, totals] = await Promise.all([
    storyCard(page.featuredStory?.story, options),
    Cause.find(published).sort(byOrder).lean<ICauseDoc[]>(),
    Partner.find(published).sort(byOrder).populate('logo').lean<IPartnerDoc[]>(),
    ProBonoHighlight.find(published)
      .sort(byOrder)
      .populate({
        ...publishedPopulate('practiceArea', options),
        select: 'slug title shortLabel',
      })
      .lean<IProBonoDoc[]>(),
    impactTotals(page.impactSummary?.measures ?? [], options),
  ]);

  return { featuredStory, causes, partners, proBono, impactTotals: totals };
}

/** Home's Pro Bono & Community story: the featured one, when it is to show there. */
export async function homeFeaturedStory(
  options: PreviewOptions = {}
): Promise<IStoryCardDoc | null> {
  const page = await Page.findOne({ key: 'responsible-business' })
    .select('featuredStory')
    .lean<Pick<IPageDoc, 'featuredStory'> | null>();

  const featured = page?.featuredStory;
  if (!featured?.showOnHome) return null;
  return storyCard(featured.story, options);
}
