import { Types } from 'mongoose';
import { Insight, User } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import type { IInsightReview, IReviewActor } from '../interfaces/insight.interface.js';
import { record } from './audit.service.js';
import { notify } from './notification.service.js';
import { permissionsFor } from './role.service.js';
import { getContentForAdmin, publishContent, saveContent } from './content-draft.service.js';
import type { ActorContext, ContentDoc } from './content.service.js';

/**
 * The review workflow (ADR-093): an author submits a post to a reviewer with a
 * note; the reviewer comments on quoted text, sends it back or approves it,
 * publishing now or at a time. The review lives on the post (`review`), apart
 * from its editable fields, so it never bumps the revision or enters a draft.
 */

interface ReviewView {
  _id: Types.ObjectId;
  title: string;
  status: string;
  review?: IInsightReview | null;
}

/** An account as the review shows it: who, by name at the time. */
async function actorOf(userId: Types.ObjectId | undefined): Promise<IReviewActor> {
  const user =
    userId === undefined
      ? null
      : await User.findById(userId).select('name').lean<{ name?: string } | null>();
  if (!userId || !user) throw new NotFoundError('User');
  return { user: userId, name: user.name ?? '' };
}

async function findPost(id: string): Promise<ReviewView> {
  const post = await Insight.findById(id).select('title status review').lean<ReviewView | null>();
  if (!post) throw new NotFoundError('Insight');
  return post;
}

function requireState(
  post: ReviewView,
  state: IInsightReview['state'],
  doing: string
): IInsightReview {
  const review = post.review;
  const wrongState = (): ConflictError =>
    new ConflictError(`Only a post ${state.replace('_', ' ')} can be ${doing}`, [
      { path: 'review.state', message: `it is ${review?.state ?? 'not submitted'}` },
    ]);
  if (!review) throw wrongState();
  if (review.state !== state) throw wrongState();
  return review;
}

/** Writes review fields only: the post's revision and draft are untouched. */
async function setReview(id: Types.ObjectId, update: Record<string, unknown>): Promise<void> {
  await Insight.updateOne({ _id: id }, update);
}

async function audit(
  action: string,
  post: ReviewView,
  context: ActorContext,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await record({
    actor: context.actorId ?? null,
    action: `insights.review.${action}`,
    entity: 'Insight',
    entityId: post._id,
    meta,
  });
}

/** Active accounts that may approve insights: the reviewer picker. */
export async function listReviewers(): Promise<
  { _id: Types.ObjectId; name: string; person: Types.ObjectId | null }[]
> {
  const users = await User.find({ isActive: true })
    .select('name role person')
    .sort({ name: 1 })
    .lean<{ _id: Types.ObjectId; name?: string; role: string; person?: Types.ObjectId | null }[]>();

  const reviewers = [];
  for (const user of users) {
    if ((await permissionsFor(user.role)).includes('approve_insights')) {
      reviewers.push({ _id: user._id, name: user.name ?? '', person: user.person ?? null });
    }
  }
  return reviewers;
}

/** Submit, or resubmit after changes, to a reviewer with an optional note. */
export async function submitForReview(
  id: string,
  input: { reviewer: string; note?: string | null },
  context: ActorContext
): Promise<ContentDoc> {
  const post = await findPost(id);
  if (post.review?.state === 'in_review') {
    throw new ConflictError('This post is already in review');
  }

  const reviewerId = new Types.ObjectId(input.reviewer);
  const reviewer = await User.findOne({ _id: reviewerId, isActive: true })
    .select('name role')
    .lean<{ _id: Types.ObjectId; name?: string; role: string } | null>();
  if (!reviewer || !(await permissionsFor(reviewer.role)).includes('approve_insights')) {
    throw new ValidationError('The reviewer must be able to approve insights', [
      { path: 'reviewer', message: 'not an active reviewer' },
    ]);
  }

  const resubmitted = post.review?.state === 'changes_requested';
  const submission = {
    state: 'in_review',
    reviewer: { user: reviewer._id, name: reviewer.name ?? '' },
    submittedBy: await actorOf(context.actorId),
    submittedAt: new Date(),
    note: input.note ?? null,
    approvedBy: null,
    approvedAt: null,
    // Not yet opened: the author keeps editing until the reviewer does (ADR-133).
    openedAt: null,
  };
  // A first submission starts a fresh thread; a resubmission keeps the
  // comments and what the reviewer saw, so they can compare.
  await setReview(post._id, {
    $set: resubmitted
      ? Object.fromEntries(
          Object.entries(submission).map(([key, value]) => [`review.${key}`, value])
        )
      : {
          review: {
            ...submission,
            message: null,
            sentBackAt: null,
            previous: null,
            comments: [],
          },
        },
  });

  await notify('review_requested', {
    insightId: post._id,
    title: post.title,
    reviewerIds: [reviewer._id],
  });
  await audit(resubmitted ? 'resubmit' : 'submit', post, context, { reviewer: reviewer._id });
  return getContentForAdmin('insights', id);
}

/** A reviewer's comment on a passage of the post. */
export async function addComment(
  id: string,
  input: { quote: string; body: string },
  context: ActorContext
): Promise<ContentDoc> {
  const post = await findPost(id);
  requireState(post, 'in_review', 'commented on');

  await setReview(post._id, {
    $push: {
      'review.comments': {
        _id: new Types.ObjectId(),
        author: await actorOf(context.actorId),
        quote: input.quote,
        body: input.body,
        createdAt: new Date(),
        resolvedAt: null,
        resolvedBy: null,
      },
    },
  });
  return getContentForAdmin('insights', id);
}

/** Mark a comment dealt with, or open it again. */
export async function resolveComment(
  id: string,
  commentId: string,
  resolved: boolean,
  context: ActorContext
): Promise<ContentDoc> {
  const post = await findPost(id);
  const exists = post.review?.comments.some((comment) => comment._id.toHexString() === commentId);
  if (!exists) throw new NotFoundError('Comment');

  await Insight.updateOne(
    { _id: post._id, 'review.comments._id': new Types.ObjectId(commentId) },
    {
      $set: {
        'review.comments.$.resolvedAt': resolved ? new Date() : null,
        'review.comments.$.resolvedBy': resolved ? await actorOf(context.actorId) : null,
      },
    }
  );
  return getContentForAdmin('insights', id);
}

/** Back to the author with a message; the comments go with it. */
export async function sendBack(
  id: string,
  message: string,
  context: ActorContext
): Promise<ContentDoc> {
  const post = await findPost(id);
  const review = requireState(post, 'in_review', 'sent back');

  // What the reviewer saw, so the resubmission's changes can be highlighted.
  const current = await getContentForAdmin('insights', id);
  await setReview(post._id, {
    $set: {
      'review.state': 'changes_requested',
      'review.message': message,
      'review.sentBackAt': new Date(),
      'review.previous': { title: current.title, body: current.body ?? null },
    },
  });

  await notify('comment_mention', {
    userIds: [review.submittedBy.user],
    where: `Changes requested on “${post.title}”`,
    link: `/content/insights/${post._id.toHexString()}`,
  });
  await audit('send_back', post, context);
  return getContentForAdmin('insights', id);
}

/** Approve, then publish now or at `at`; optionally tell the author. */
export async function approve(
  id: string,
  input: { at: Date | null; notifyAuthor: boolean; showOnHome?: boolean | undefined },
  context: ActorContext
): Promise<ContentDoc> {
  const post = await findPost(id);
  const review = requireState(post, 'in_review', 'approved');

  // An edit like any other, so it goes live with the rest of the post.
  if (input.showOnHome !== undefined) {
    const current = await getContentForAdmin('insights', id);
    await saveContent('insights', id, current.revision, { showOnHome: input.showOnHome }, context);
  }

  // Publishing first: if there is nothing to publish (a 409), nothing is approved.
  await publishContent('insights', id, input.at, context);
  await setReview(post._id, {
    $set: {
      'review.state': 'approved',
      'review.approvedBy': await actorOf(context.actorId),
      'review.approvedAt': new Date(),
    },
  });

  if (input.notifyAuthor) {
    await notify('comment_mention', {
      userIds: [review.submittedBy.user],
      where: `“${post.title}” was approved`,
      link: `/content/insights/${post._id.toHexString()}`,
    });
  }
  await audit('approve', post, context, { at: input.at?.toISOString() ?? null });
  return getContentForAdmin('insights', id);
}

/**
 * The chosen reviewer opened the post: from now on its author can no longer
 * edit it (I1-5, ADR-133). Only the first opening counts.
 */
export async function markOpenedByReviewer(id: string, userId: Types.ObjectId): Promise<void> {
  await Insight.updateOne(
    {
      _id: id,
      'review.state': 'in_review',
      'review.reviewer.user': userId,
      'review.openedAt': null,
    },
    { $set: { 'review.openedAt': new Date() } }
  );
}
