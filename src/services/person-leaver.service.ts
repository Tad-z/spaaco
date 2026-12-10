import { Types } from 'mongoose';
import { Insight, Page, Person, PracticeArea } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { PUBLIC_PATH_PREFIX, publicPathFor } from '../helpers/redirect-path.helper.js';
import type { LEAVER_POSTS } from '../constants/enums.js';
import { invalidateEntity } from './cache.service.js';
import { record } from './audit.service.js';
import { getContentForAdmin, unpublishContent } from './content-draft.service.js';
import type { ActorContext, ContentDoc } from './content.service.js';
import { redirectOnRename } from './redirect.service.js';

/**
 * Someone leaving the firm (ADR-087): their profile comes off the site, nothing
 * is deleted, and the editor decides what happens to their bylines, their
 * key-contact cards, their place on Home and their old address.
 *
 * Bylines change on the live posts. A post's unpublished draft is left as it
 * is, as a draft of anything else would be.
 */

export interface LeaverSummary {
  /** Live posts that credit them, as author or co-author. */
  readonly insights: number;
  readonly keyContactFor: { _id: Types.ObjectId; slug: string; title: string }[];
  readonly onHome: boolean;
  readonly leftAt: Date | null;
}

export interface LeaveInput {
  readonly posts: (typeof LEAVER_POSTS)[number];
  readonly reassignTo?: string;
  readonly removeKeyContact: boolean;
  readonly removeFromHome: boolean;
  readonly redirect: boolean;
}

interface LeaverDoc {
  _id: Types.ObjectId;
  slug: string;
  status: string;
  honorific?: string | null;
  firstName: string;
  lastName: string;
  postNominals?: string | null;
  featuredInLeadership?: boolean;
  leftAt?: Date | null;
}

async function findLeaver(id: string): Promise<LeaverDoc> {
  const person = await Person.findById(id)
    .select('slug status honorific firstName lastName postNominals featuredInLeadership leftAt')
    .lean<LeaverDoc | null>();
  if (!person) throw new NotFoundError('Attorney');
  return person;
}

/** The byline a kept name reads as: the public display rule, only "Dr." kept. */
const bylineOf = (person: LeaverDoc): string => {
  const prefix = person.honorific === 'Dr.' ? 'Dr. ' : '';
  const suffix = person.postNominals ? `, ${person.postNominals}` : '';
  return `${prefix}${person.firstName} ${person.lastName}${suffix}`;
};

const creditsFilter = (id: Types.ObjectId): Record<string, unknown> => ({
  $or: [{ author: id }, { 'coAuthors.person': id }],
});

/** What the leaver dialog lists before anything changes. */
export async function getLeaverSummary(id: string): Promise<LeaverSummary> {
  const person = await findLeaver(id);
  const [insights, keyContactFor, homePick] = await Promise.all([
    Insight.countDocuments(creditsFilter(person._id)),
    // The lead card, or a key contact (ADR-086).
    PracticeArea.find({ $or: [{ lead: person._id }, { keyContacts: person._id }] })
      .select('slug title')
      .sort({ order: 1 })
      .lean<{ _id: Types.ObjectId; slug: string; title: string }[]>(),
    Page.exists({ key: 'home', 'leadershipSection.people': person._id }),
  ]);

  return {
    insights,
    keyContactFor,
    onHome: person.featuredInLeadership === true || homePick !== null,
    leftAt: person.leftAt ?? null,
  };
}

/** Moves, renames or drops their credit on every live post. Returns how many posts changed. */
async function moveBylines(person: LeaverDoc, input: LeaveInput): Promise<number> {
  const id = person._id;
  const count = await Insight.countDocuments(creditsFilter(id));
  if (count === 0) return 0;

  const byline = bylineOf(person);
  const target = input.reassignTo === undefined ? null : new Types.ObjectId(input.reassignTo);

  const author =
    input.posts === 'reassign'
      ? { author: target }
      : input.posts === 'keep_name'
        ? { author: null, authorName: byline }
        : // A null author is the firm's own byline.
          { author: null };
  await Insight.updateMany({ author: id }, { $set: author, $inc: { revision: 1 } });

  if (input.posts === 'firm') {
    await Insight.updateMany(
      { 'coAuthors.person': id },
      { $pull: { coAuthors: { person: id } }, $inc: { revision: 1 } }
    );
  } else {
    const entry =
      input.posts === 'reassign'
        ? { 'coAuthors.$[credit].person': target }
        : { 'coAuthors.$[credit].person': null, 'coAuthors.$[credit].name': byline };
    await Insight.updateMany(
      { 'coAuthors.person': id },
      { $set: entry, $inc: { revision: 1 } },
      { arrayFilters: [{ 'credit.person': id }] }
    );
  }

  invalidateEntity('insight');
  return count;
}

async function assertReassignTarget(id: string, input: LeaveInput): Promise<void> {
  if (input.posts !== 'reassign') return;

  const target = await Person.findOne({
    _id: input.reassignTo,
    status: 'published',
    leftAt: null,
  })
    .select('_id')
    .lean<{ _id: Types.ObjectId } | null>();

  if (input.reassignTo === id || !target) {
    throw new ValidationError('Choose someone at the firm to take their posts', [
      { path: 'reassignTo', message: 'must be another published profile' },
    ]);
  }
}

export async function markLeaver(
  id: string,
  input: LeaveInput,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const person = await findLeaver(id);
  if (person.leftAt) throw new ConflictError('They are already marked as having left');
  await assertReassignTarget(id, input);

  const posts = await moveBylines(person, input);

  let keyContacts = 0;
  if (input.removeKeyContact) {
    const result = await PracticeArea.updateMany(
      { lead: person._id },
      { $set: { lead: null }, $inc: { revision: 1 } }
    );
    // Key contacts too (ADR-086).
    const contacts = await PracticeArea.updateMany(
      { keyContacts: person._id },
      { $pull: { keyContacts: person._id }, $inc: { revision: 1 } }
    );
    keyContacts = result.modifiedCount + contacts.modifiedCount;
    if (keyContacts > 0) invalidateEntity('practiceArea');
  }

  const wasLive = person.status === 'published';
  if (wasLive) await unpublishContent('people', id, context);

  await Person.updateOne(
    { _id: person._id },
    {
      $set: {
        leftAt: new Date(),
        ...(input.removeFromHome ? { featuredInLeadership: false } : {}),
        updatedBy: context.actorId ?? null,
      },
      $inc: { revision: 1 },
    }
  );
  invalidateEntity('person', person.slug);

  // Home's picked people too (ADR-084); the live page only, like key contacts.
  if (input.removeFromHome) {
    const home = await Page.updateOne(
      { key: 'home', 'leadershipSection.people': person._id },
      { $pull: { 'leadershipSection.people': person._id }, $inc: { revision: 1 } }
    );
    if (home.modifiedCount > 0) invalidateEntity('page', 'home');
  }

  // Their old address sends visitors to the directory.
  const from = publicPathFor('people', person.slug);
  const directory = PUBLIC_PATH_PREFIX.people;
  if (input.redirect && wasLive && from !== null && directory !== undefined) {
    await redirectOnRename(from, directory, context);
  }

  await record({
    actor: context.actorId ?? null,
    action: 'people.leave',
    entity: 'Person',
    entityId: person._id,
    meta: { slug: person.slug, posts: input.posts, postsChanged: posts, keyContacts },
  });

  return getContentForAdmin('people', id);
}
