import { Types } from 'mongoose';
import { GuestAuthor, Insight, Person } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import type { IGuestAuthor } from '../interfaces/guest-author.interface.js';
import { invalidateEntity } from './cache.service.js';
import { record } from './audit.service.js';
import { assertMediaKinds } from './media.service.js';
import type { ActorContext } from './content.service.js';

/**
 * Guest authors (ADR-087): bylines for writers without a profile page.
 *
 * A post names its guest in `authorName` or a co-author's `name`, which the
 * insight editor fills from this list, so a guest's posts are found by name.
 * Renaming a guest renames their bylines; linking one to a profile moves the
 * bylines to it.
 */

export type GuestAuthorWithPosts = IGuestAuthor & { posts: number };

export interface GuestAuthorInput {
  readonly name?: string;
  readonly organisation?: string | null;
  readonly photo?: string | null;
}

const postsFilter = (name: string): Record<string, unknown> => ({
  $or: [{ authorName: name }, { 'coAuthors.name': name }],
});

const withPosts = async (guest: IGuestAuthor): Promise<GuestAuthorWithPosts> => ({
  ...guest,
  posts: await Insight.countDocuments(postsFilter(guest.name)),
});

const taken = (): ConflictError =>
  new ConflictError('A guest author with that byline already exists', [
    { path: 'name', message: 'bylines must be unique' },
  ]);

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && (error as { code: unknown }).code === 11000;

async function findGuest(id: string): Promise<IGuestAuthor> {
  const guest = await GuestAuthor.findById(id).lean<IGuestAuthor | null>();
  if (!guest) throw new NotFoundError('Guest author');
  return guest;
}

/** Every guest, by name, with how many posts name them. The list is short. */
export async function listGuestAuthors(): Promise<GuestAuthorWithPosts[]> {
  const guests = await GuestAuthor.find().sort({ name: 1 }).lean<IGuestAuthor[]>();
  return Promise.all(guests.map(withPosts));
}

export async function createGuestAuthor(
  input: GuestAuthorInput,
  context: ActorContext = {}
): Promise<GuestAuthorWithPosts> {
  await assertMediaKinds('GuestAuthor', { ...input });

  try {
    const created = await GuestAuthor.create({ ...input, createdBy: context.actorId ?? null });
    const guest = created.toObject<IGuestAuthor>();
    await audit('create', guest, context);
    return await withPosts(guest);
  } catch (error) {
    if (isDuplicateKey(error)) throw taken();
    throw error;
  }
}

/** Renames carry through to the bylines that name them. */
export async function updateGuestAuthor(
  id: string,
  input: GuestAuthorInput,
  context: ActorContext = {}
): Promise<GuestAuthorWithPosts> {
  const before = await findGuest(id);
  await assertMediaKinds('GuestAuthor', { ...input });

  let updated: IGuestAuthor | null;
  try {
    updated = await GuestAuthor.findByIdAndUpdate(
      id,
      { $set: input },
      { new: true, runValidators: true }
    ).lean<IGuestAuthor | null>();
  } catch (error) {
    if (isDuplicateKey(error)) throw taken();
    throw error;
  }
  if (!updated) throw new NotFoundError('Guest author');

  if (updated.name !== before.name) {
    await Insight.updateMany(
      { authorName: before.name },
      { $set: { authorName: updated.name }, $inc: { revision: 1 } }
    );
    await Insight.updateMany(
      { 'coAuthors.name': before.name },
      { $set: { 'coAuthors.$[credit].name': updated.name }, $inc: { revision: 1 } },
      { arrayFilters: [{ 'credit.name': before.name }] }
    );
    invalidateEntity('insight');
  }

  await audit('update', updated, context);
  return withPosts(updated);
}

/** Their posts keep the byline as plain text. */
export async function deleteGuestAuthor(id: string, context: ActorContext = {}): Promise<void> {
  const guest = await GuestAuthor.findByIdAndDelete(id).lean<IGuestAuthor | null>();
  if (!guest) throw new NotFoundError('Guest author');
  await audit('delete', guest, context);
}

/**
 * They joined the firm: every post naming them now credits `personId`, and the
 * guest is removed unless `keepGuest` says otherwise.
 */
export async function linkGuestAuthor(
  id: string,
  personId: string,
  keepGuest: boolean,
  context: ActorContext = {}
): Promise<{ posts: number; guest: GuestAuthorWithPosts | null }> {
  const guest = await findGuest(id);
  const person = await Person.findOne({ _id: personId, leftAt: null })
    .select('_id')
    .lean<{ _id: Types.ObjectId } | null>();
  if (!person) {
    throw new ValidationError('Choose a profile at the firm', [
      { path: 'person', message: 'must be a profile that has not left' },
    ]);
  }

  const posts = await Insight.countDocuments(postsFilter(guest.name));
  await Insight.updateMany(
    { authorName: guest.name },
    { $set: { author: person._id, authorName: null, authorPhoto: null }, $inc: { revision: 1 } }
  );
  await Insight.updateMany(
    { 'coAuthors.name': guest.name },
    {
      $set: {
        'coAuthors.$[credit].person': person._id,
        'coAuthors.$[credit].name': null,
        'coAuthors.$[credit].photo': null,
      },
      $inc: { revision: 1 },
    },
    { arrayFilters: [{ 'credit.name': guest.name }] }
  );
  if (posts > 0) invalidateEntity('insight');

  await record({
    actor: context.actorId ?? null,
    action: 'guest-authors.link',
    entity: 'GuestAuthor',
    entityId: guest._id,
    meta: { person: personId, posts, keepGuest },
  });

  if (!keepGuest) {
    await GuestAuthor.deleteOne({ _id: guest._id });
    return { posts, guest: null };
  }

  const linked = await GuestAuthor.findByIdAndUpdate(
    guest._id,
    { $set: { person: new Types.ObjectId(personId) } },
    { new: true }
  ).lean<IGuestAuthor | null>();
  return { posts, guest: linked ? await withPosts(linked) : null };
}

async function audit(
  action: 'create' | 'update' | 'delete',
  guest: IGuestAuthor,
  context: ActorContext
): Promise<void> {
  await record({
    actor: context.actorId ?? null,
    action: `guest-authors.${action}`,
    entity: 'GuestAuthor',
    entityId: guest._id,
    meta: {},
  });
}
