import type { Types } from 'mongoose';
import { GuestAuthor, Insight, Person } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import type { IGuestAuthor } from '../interfaces/guest-author.interface.js';
import { record } from './audit.service.js';
import { assertMediaKinds } from './media.service.js';
import type { ActorContext } from './content.service.js';

/**
 * Guest authors (ADR-087): bylines for writers without a profile page.
 *
 * A post names its guest in `authorName` or a co-author's `name`, which the
 * insight editor fills from this list, so a guest's posts are found by name.
 * Linking one to a profile only records the link; their posts keep the
 * byline as plain text (ADR-154). O9 offers only Add and
 * Link to a profile, so a guest is never renamed or deleted by hand (ADR-132).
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

/** They joined the firm: the guest records the profile; no post changes (ADR-154). */
export async function linkGuestAuthor(
  id: string,
  personId: string,
  context: ActorContext = {}
): Promise<GuestAuthorWithPosts> {
  const guest = await findGuest(id);
  const person = await Person.findOne({ _id: personId, leftAt: null })
    .select('_id')
    .lean<{ _id: Types.ObjectId } | null>();
  if (!person) {
    throw new ValidationError('Choose a profile at the firm', [
      { path: 'person', message: 'must be a profile that has not left' },
    ]);
  }

  const linked = await GuestAuthor.findByIdAndUpdate(
    guest._id,
    { $set: { person: person._id } },
    { new: true }
  ).lean<IGuestAuthor | null>();
  if (!linked) throw new NotFoundError('Guest author');

  await record({
    actor: context.actorId ?? null,
    action: 'guest-authors.link',
    entity: 'GuestAuthor',
    entityId: guest._id,
    meta: { person: personId },
  });
  return withPosts(linked);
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
