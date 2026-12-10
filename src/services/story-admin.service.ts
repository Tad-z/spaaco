import { Types } from 'mongoose';
import { Cause, Draft, Insight, Media, Partner, Story } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { publicPathFor } from '../helpers/redirect-path.helper.js';
import { invalidateEntity } from './cache.service.js';
import { record } from './audit.service.js';
import { createContent } from './content.service.js';
import type { ActorContext, ContentDoc } from './content.service.js';
import { getContentForAdmin, publishContent, unpublishContent } from './content-draft.service.js';
import { redirectOnRename } from './redirect.service.js';
import { CONTENT_CREATE_SCHEMAS } from '../validators/content.validator.js';
import type { IInsight } from '../interfaces/insight.interface.js';
import type { MediaKind } from '../types/api.js';

/**
 * Responsible Business actions beyond one story's edit (ADR-121, ADR-124):
 * tagging stories with a cause or partner, and moving older Insights posts
 * into stories.
 */

export interface TagInput {
  readonly stories: readonly string[];
  readonly cause?: string;
  readonly partner?: string;
}

/**
 * Add a cause or a partner to stories ("Tag 2 stories", "Shows on"). Their
 * existing ones stay. Live stories change at once, and a saved draft holding
 * the same list gets it too, so publishing the draft later keeps the tag.
 */
export async function tagStories(input: TagInput, context: ActorContext): Promise<number> {
  const field = input.cause !== undefined ? 'causes' : 'partners';
  const target = new Types.ObjectId(input.cause ?? input.partner);
  const exists =
    field === 'causes'
      ? await Cause.exists({ _id: target })
      : await Partner.exists({ _id: target });
  if (!exists) throw new NotFoundError(field === 'causes' ? 'Cause' : 'Partner');

  const ids = [...new Set(input.stories)].map((id) => new Types.ObjectId(id));
  if ((await Story.countDocuments({ _id: { $in: ids } })) !== ids.length) {
    throw new NotFoundError('One or more stories');
  }

  const updated = (
    await Story.updateMany(
      { _id: { $in: ids }, [field]: { $ne: target } },
      { $addToSet: { [field]: target }, $inc: { revision: 1 } }
    )
  ).modifiedCount;
  await Draft.updateMany(
    {
      entity: 'stories',
      key: { $in: ids.map((id) => id.toHexString()) },
      [`data.${field}`]: { $exists: true },
    },
    { $addToSet: { [`data.${field}`]: target.toHexString() } }
  );

  invalidateEntity('story');
  await record({
    actor: context.actorId ?? null,
    action: 'stories.tag',
    entity: 'Story',
    meta: { [field]: target.toHexString(), count: updated },
  });
  return updated;
}

/** Words that mark an older post as Responsible Business rather than legal news. */
const CSR_WORDS =
  /\b(csr|pro bono|outreach|food bank|charit\w*|donat\w*|volunteer\w*|community|adopt a school|catch them young|privacy week|sponsor\w*|scholarship\w*|school visit\w*)\b/i;

export interface MoveCandidate {
  readonly id: string;
  readonly title: string;
  readonly type: NonNullable<IInsight['type']>;
  readonly status: IInsight['status'];
  readonly publishedAt: string | null;
  readonly path: string;
  readonly photos: number;
}

type InsightRow = Pick<
  IInsight,
  'title' | 'slug' | 'type' | 'status' | 'publishedAt' | 'categories' | 'gallery' | 'excerpt'
> & { _id: Types.ObjectId };

/**
 * Older Insights posts that look like CSR: the pro bono category, or CSR words
 * in the title or summary. Posts already moved (a story has the slug) are left out.
 */
export async function listMoveCandidates(): Promise<MoveCandidate[]> {
  const insights = await Insight.find({
    $or: [
      { categories: 'pro_bono' },
      { title: { $regex: CSR_WORDS } },
      { excerpt: { $regex: CSR_WORDS } },
    ],
  })
    .select('title slug type status publishedAt categories gallery excerpt')
    .sort({ publishedAt: -1, createdAt: -1 })
    .limit(200)
    .lean<InsightRow[]>();

  const moved = new Set(
    (
      await Story.find({ slug: { $in: insights.map((insight) => insight.slug) } })
        .select('slug')
        .lean<{ slug: string }[]>()
    ).map((story) => story.slug)
  );

  return insights
    .filter((insight) => !moved.has(insight.slug))
    .map((insight) => ({
      id: insight._id.toHexString(),
      title: insight.title,
      type: insight.type,
      status: insight.status,
      publishedAt: insight.publishedAt?.toISOString() ?? null,
      path: `/insights/${insight.slug}`,
      photos: insight.gallery?.length ?? 0,
    }));
}

export interface MoveInput {
  readonly causes: readonly string[];
  readonly partners: readonly string[];
  /** Keep the old address working with a permanent redirect. */
  readonly redirect: boolean;
  /** Take the post out of Insights (unpublish it). */
  readonly removeFromInsights: boolean;
}

const day = (value: Date | null | undefined): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

/**
 * An insight becomes a story with the same text, photos, videos, date and
 * address slug (design S11). A live post becomes a live story. The insight is
 * kept, so it can be moved back by publishing it again, which also drops the
 * automatic redirect (ADR-086).
 */
export async function moveInsightToStory(
  insightId: string,
  input: MoveInput,
  context: ActorContext
): Promise<ContentDoc> {
  const insight = await Insight.findById(insightId).lean<
    (IInsight & { _id: Types.ObjectId }) | null
  >();
  if (!insight) throw new NotFoundError('Insight');
  if (await Story.exists({ slug: insight.slug })) {
    throw new ConflictError('This post has already been moved to Responsible Business');
  }

  const kinds = new Map(
    (
      await Media.find({ _id: { $in: insight.gallery ?? [] } })
        .select('kind')
        .lean<{ _id: Types.ObjectId; kind: MediaKind }[]>()
    ).map((media) => [media._id.toHexString(), media.kind])
  );
  const gallery = (insight.gallery ?? []).map((id) => id.toHexString());

  const parsed = CONTENT_CREATE_SCHEMAS.stories.safeParse({
    slug: insight.slug,
    title: insight.title,
    startDate: day(insight.event?.startsAt ?? insight.publishedAt),
    summary: insight.excerpt ? insight.excerpt.slice(0, 300) : null,
    body: insight.body ?? null,
    coverImage: insight.coverImage?.toHexString() ?? null,
    gallery: gallery
      .filter((id) => kinds.get(id) === 'image')
      .map((image) => ({ image, caption: null })),
    videos: gallery
      .filter((id) => kinds.get(id) === 'video')
      .map((video) => ({ video, caption: null })),
    causes: [...input.causes],
    partners: [...input.partners],
    seo: {
      title: insight.seo?.title ?? null,
      description: insight.seo?.description ?? null,
      ogImage: insight.seo?.ogImage?.toHexString() ?? null,
    },
  });
  if (!parsed.success) {
    throw new ValidationError(
      'This post cannot become a story as it is',
      parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
    );
  }

  const created = await createContent('stories', parsed.data as Record<string, unknown>, context);
  const storyId = created._id.toHexString();
  const live = insight.status === 'published';

  if (live) {
    await publishContent('stories', storyId, null, context, 'Moved from Insights');
    if (input.removeFromInsights) await unpublishContent('insights', insightId, context);
    if (input.redirect) {
      const from = publicPathFor('insights', insight.slug);
      const to = publicPathFor('stories', insight.slug);
      if (from !== null && to !== null) await redirectOnRename(from, to, context);
    }
  }

  invalidateEntity('insight', insight.slug);
  await record({
    actor: context.actorId ?? null,
    action: 'stories.move',
    entity: 'Story',
    entityId: created._id,
    meta: { insight: insightId, slug: insight.slug, live },
  });

  return getContentForAdmin('stories', storyId);
}
