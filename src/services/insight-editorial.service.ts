import { Types } from 'mongoose';
import { Draft, Insight, Page, Person, PracticeArea, Topic } from '../models/index.js';
import { NotFoundError, ValidationError } from '../core/errors.js';
import { overlap, wordsOf } from '../helpers/similarity.helper.js';
import { publicPathFor } from '../helpers/redirect-path.helper.js';
import { invalidateEntity } from './cache.service.js';
import { record } from './audit.service.js';
import { assertCategoriesExist } from './insight-category.service.js';
import { getContentForAdmin, unpublishContent } from './content-draft.service.js';
import { redirectOnRename } from './redirect.service.js';
import type { ActorContext, ContentDoc } from './content.service.js';
import type { IInsight } from '../interfaces/insight.interface.js';

/**
 * Insights editorial on many posts or around one (ADR-094): bulk changes, the
 * unpublish options and the duplicate warning.
 */

/** A post has at most four practice areas (design I9). */
const MAX_PRACTICE_AREAS = 4;

export type BulkAction =
  | 'add_practice_area'
  | 'remove_practice_area'
  | 'add_topic'
  | 'remove_topic'
  | 'set_category'
  | 'unpublish';

export interface BulkInput {
  readonly ids: readonly string[];
  readonly action: BulkAction;
  readonly practiceArea?: string;
  readonly topic?: string;
  readonly category?: string;
}

interface BulkPost {
  _id: Types.ObjectId;
  title: string;
  status: string;
  practiceAreas: Types.ObjectId[];
}

/**
 * Apply one change to many posts. Live posts change at once ("Apply and
 * publish"); a saved draft holding the same field gets the same change, so
 * publishing it later does not undo this.
 */
export async function bulkUpdate(input: BulkInput, context: ActorContext): Promise<number> {
  const ids = [...new Set(input.ids)].map((id) => new Types.ObjectId(id));
  const posts = await Insight.find({ _id: { $in: ids } })
    .select('title status practiceAreas')
    .lean<BulkPost[]>();
  if (posts.length !== ids.length) throw new NotFoundError('One or more insights');

  const keys = ids.map((id) => id.toHexString());
  let updated = 0;

  if (input.action === 'unpublish') {
    for (const post of posts.filter((p) => p.status === 'published')) {
      await unpublishContent('insights', post._id.toHexString(), context);
      updated += 1;
    }
  } else if (input.action === 'set_category') {
    const category = requireField(input.category, 'category');
    await assertCategoriesExist([category]);
    updated = (
      await Insight.updateMany(
        { _id: { $in: ids } },
        { $set: { categories: [category] }, $inc: { revision: 1 } }
      )
    ).modifiedCount;
    await Draft.updateMany(
      { entity: 'insights', key: { $in: keys }, 'data.categories': { $exists: true } },
      { $set: { 'data.categories': [category] } }
    );
  } else if (input.action === 'add_topic' || input.action === 'remove_topic') {
    // Topics have no limit per post (ADR-155), so tagging is a plain add or remove.
    const topic = new Types.ObjectId(requireField(input.topic, 'topic'));
    if (!(await Topic.exists({ _id: topic }))) throw new NotFoundError('Topic');
    const adding = input.action === 'add_topic';
    updated = (
      await Insight.updateMany(
        adding
          ? { _id: { $in: ids }, topics: { $ne: topic } }
          : { _id: { $in: ids }, topics: topic },
        {
          ...(adding ? { $addToSet: { topics: topic } } : { $pull: { topics: topic } }),
          $inc: { revision: 1 },
        }
      )
    ).modifiedCount;
    await Draft.updateMany(
      { entity: 'insights', key: { $in: keys }, 'data.topics': { $exists: true } },
      adding
        ? { $addToSet: { 'data.topics': topic.toHexString() } }
        : { $pull: { 'data.topics': topic.toHexString() } }
    );
  } else {
    const area = new Types.ObjectId(requireField(input.practiceArea, 'practiceArea'));
    if (!(await PracticeArea.exists({ _id: area }))) throw new NotFoundError('Practice area');
    const adding = input.action === 'add_practice_area';

    if (adding) {
      const full = posts.filter(
        (post) =>
          !post.practiceAreas.some((existing) => existing.equals(area)) &&
          post.practiceAreas.length >= MAX_PRACTICE_AREAS
      );
      if (full.length > 0) {
        throw new ValidationError('A post can have up to four practice areas', [
          ...full.map((post) => ({ path: 'ids', message: `${post.title} already has four` })),
        ]);
      }
    }

    const change = adding
      ? { $addToSet: { practiceAreas: area } }
      : { $pull: { practiceAreas: area } };
    const filter = adding
      ? { _id: { $in: ids }, practiceAreas: { $ne: area } }
      : { _id: { $in: ids }, practiceAreas: area };
    updated = (await Insight.updateMany(filter, { ...change, $inc: { revision: 1 } }))
      .modifiedCount;

    const draftChange = adding
      ? { $addToSet: { 'data.practiceAreas': area.toHexString() } }
      : { $pull: { 'data.practiceAreas': area.toHexString() } };
    await Draft.updateMany(
      { entity: 'insights', key: { $in: keys }, 'data.practiceAreas': { $exists: true } },
      draftChange
    );
  }

  invalidateEntity('insight');
  await record({
    actor: context.actorId ?? null,
    action: 'insights.bulk',
    entity: 'Insight',
    meta: { action: input.action, count: updated, ids: keys },
  });
  return updated;
}

function requireField(value: string | undefined, path: string): string {
  if (value === undefined) {
    throw new ValidationError(`${path} is required for this action`, [
      { path, message: 'required for this action' },
    ]);
  }
  return value;
}

export interface UnpublishOptions {
  readonly redirect: 'listing' | 'post' | 'none';
  readonly redirectTo?: string;
  readonly removeFromFeatured: boolean;
  readonly removeFromProfile: boolean;
}

/** Unpublish, then send the old address on and take the post out of where it was shown. */
export async function unpublishWithOptions(
  id: string,
  options: UnpublishOptions,
  context: ActorContext
): Promise<ContentDoc> {
  const post = await Insight.findById(id).select('slug').lean<{ slug: string } | null>();
  if (!post) throw new NotFoundError('Insight');

  let target: string | null = null;
  if (options.redirect === 'listing') target = '/insights';
  if (options.redirect === 'post') {
    const other =
      options.redirectTo === undefined || options.redirectTo === id
        ? null
        : await Insight.findOne({ _id: options.redirectTo, status: 'published' })
            .select('slug')
            .lean<{ slug: string } | null>();
    if (!other) {
      throw new ValidationError('Choose a live post to send visitors to', [
        { path: 'redirectTo', message: 'a live post other than this one' },
      ]);
    }
    target = publicPathFor('insights', other.slug);
  }

  await unpublishContent('insights', id, context);

  const from = publicPathFor('insights', post.slug);
  if (target !== null && from !== null) await redirectOnRename(from, target, context);

  const postId = new Types.ObjectId(id);
  if (options.removeFromFeatured) {
    await Insight.updateOne({ _id: postId }, { $set: { featured: false } });
    // Each list only where the page has it: `$pull` through a null section fails.
    await Page.updateOne(
      { key: 'insights', 'featuredCarousel.posts': postId },
      { $pull: { 'featuredCarousel.posts': postId } }
    );
    await Page.updateOne(
      { key: 'home', 'insightsSection.pinned': postId },
      { $pull: { 'insightsSection.pinned': postId } }
    );
    invalidateEntity('page', 'insights');
    invalidateEntity('page', 'home');
  }
  if (options.removeFromProfile) {
    await Person.updateMany(
      { 'publications.insight': postId },
      { $pull: { publications: { insight: postId } } }
    );
    invalidateEntity('person');
  }

  await record({
    actor: context.actorId ?? null,
    action: 'insights.unpublish_options',
    entity: 'Insight',
    entityId: postId,
    meta: { slug: post.slug, ...options },
  });
  return getContentForAdmin('insights', id);
}

export interface DuplicateMatch {
  post: {
    _id: Types.ObjectId;
    slug: string;
    title: string;
    type?: IInsight['type'];
    format: 'article' | 'video';
  };
  publishedAt: Date | null;
  practiceAreas: string[];
  samePracticeArea: boolean;
  score: number;
}

interface Candidate {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  type?: IInsight['type'];
  format: 'article' | 'video';
  publishedAt?: Date | null;
  practiceAreas: { _id: Types.ObjectId; title: string }[];
}

/** Half the title's meaningful words in common, ignoring case and punctuation. */
const SIMILAR_TITLE = 0.5;

/**
 * Live posts this one may repeat: those with a similar title, on the title
 * alone (ADR-157). Candidates come from the text index over this post's title,
 * so the check stays cheap however many posts there are.
 */
export async function findDuplicates(id: string): Promise<DuplicateMatch[]> {
  const draft = await getContentForAdmin('insights', id);
  const title = typeof draft.title === 'string' ? draft.title : '';
  const areas = new Set(
    (Array.isArray(draft.practiceAreas) ? draft.practiceAreas : []).map((area) => String(area))
  );

  const titleWords = wordsOf(title);
  if (titleWords.size === 0) return [];

  const candidates = await Insight.find({
    $text: { $search: [...titleWords].join(' ') },
    status: 'published',
    _id: { $ne: new Types.ObjectId(id) },
  })
    .select({
      score: { $meta: 'textScore' },
      slug: 1,
      title: 1,
      type: 1,
      format: 1,
      publishedAt: 1,
      practiceAreas: 1,
    })
    .sort({ score: { $meta: 'textScore' } })
    .limit(20)
    .populate('practiceAreas', 'title')
    .lean<Candidate[]>();

  return candidates
    .map((candidate) => ({
      post: {
        _id: candidate._id,
        slug: candidate.slug,
        title: candidate.title,
        type: candidate.type,
        format: candidate.format,
      },
      publishedAt: candidate.publishedAt ?? null,
      practiceAreas: candidate.practiceAreas.map((area) => area.title),
      samePracticeArea: candidate.practiceAreas.some((area) => areas.has(area._id.toHexString())),
      score: overlap(titleWords, wordsOf(candidate.title)),
    }))
    .filter((match) => match.score >= SIMILAR_TITLE)
    .sort((a, b) => b.score - a.score);
}
