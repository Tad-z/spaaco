import { Types } from 'mongoose';
import { Draft, Insight, Topic } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { slugCandidate, slugify } from '../helpers/slug.helper.js';
import type { ITopic } from '../interfaces/topic.interface.js';
import { invalidateEntity } from './cache.service.js';
import { record } from './audit.service.js';
import type { ActorContext } from './content.service.js';

/**
 * Topics (ADR-155): subjects a post is tagged with beside its practice areas.
 * A post stores topic ids, so a rename is one write here; the slug follows
 * the name, and the public site filters by it.
 */

export type TopicWithCount = ITopic & { postCount: number };

const withCount = async (topic: ITopic): Promise<TopicWithCount> => ({
  ...topic,
  postCount: await Insight.countDocuments({ topics: topic._id }),
});

export async function listTopicsForAdmin(): Promise<TopicWithCount[]> {
  const topics = await Topic.find().sort({ order: 1, name: 1 }).lean<ITopic[]>();
  return Promise.all(topics.map(withCount));
}

/** A topic's id by its slug, or null when there is none. */
export async function findTopicId(slug: string): Promise<Types.ObjectId | null> {
  const topic = await Topic.findOne({ slug }).select('_id').lean<{ _id: Types.ObjectId } | null>();
  return topic?._id ?? null;
}

/** A post may only be tagged with topics that exist. */
export async function assertTopicsExist(ids: unknown): Promise<void> {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const unique = [...new Set(ids.map(String))];
  if ((await Topic.countDocuments({ _id: { $in: unique } })) !== unique.length) {
    throw new ValidationError('There is no such topic', [
      { path: 'topics', message: 'one or more topics do not exist' },
    ]);
  }
}

async function findTopic(id: string): Promise<ITopic> {
  const topic = await Topic.findById(id).lean<ITopic | null>();
  if (!topic) throw new NotFoundError('Topic');
  return topic;
}

const nameTaken = (): ConflictError =>
  new ConflictError('A topic with that name already exists', [
    { path: 'name', message: 'topic names must be unique' },
  ]);

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && (error as { code: unknown }).code === 11000;

/** `Data protection` → `data-protection`, with a number added if another topic has it. */
async function slugFor(name: string, except?: Types.ObjectId): Promise<string> {
  const base = slugify(name, 80) || 'topic';
  for (let attempt = 1; ; attempt += 1) {
    const slug = slugCandidate(base, attempt, 80);
    const taken = await Topic.exists({ slug, ...(except ? { _id: { $ne: except } } : {}) });
    if (!taken) return slug;
  }
}

async function audit(action: string, context: ActorContext, topic?: ITopic): Promise<void> {
  invalidateEntity('insight');
  await record({
    actor: context.actorId ?? null,
    action: `topic.${action}`,
    entity: 'Topic',
    ...(topic ? { entityId: topic._id, meta: { slug: topic.slug } } : {}),
  });
}

export async function createTopic(
  input: { name: string },
  context: ActorContext = {}
): Promise<TopicWithCount> {
  const last = await Topic.findOne().sort({ order: -1 }).select('order').lean();
  try {
    const created = await Topic.create({
      name: input.name,
      slug: await slugFor(input.name),
      order: (last?.order ?? -1) + 1,
      createdBy: context.actorId ?? null,
    });
    const topic = created.toObject<ITopic>();
    await audit('create', context, topic);
    return { ...topic, postCount: 0 };
  } catch (error) {
    if (isDuplicateKey(error)) throw nameTaken();
    throw error;
  }
}

export async function updateTopic(
  id: string,
  input: { name: string },
  context: ActorContext = {}
): Promise<TopicWithCount> {
  const topic = await findTopic(id);
  try {
    const updated = await Topic.findByIdAndUpdate(
      id,
      { $set: { name: input.name, slug: await slugFor(input.name, topic._id) } },
      { new: true, runValidators: true }
    ).lean<ITopic | null>();
    if (!updated) throw new NotFoundError('Topic');
    await audit('update', context, updated);
    return await withCount(updated);
  } catch (error) {
    if (isDuplicateKey(error)) throw nameTaken();
    throw error;
  }
}

/** Removing a topic takes it off every post, and off posts' unpublished edits. */
export async function deleteTopic(id: string, context: ActorContext = {}): Promise<void> {
  const topic = await findTopic(id);
  await Insight.updateMany({ topics: topic._id }, { $pull: { topics: topic._id } });
  await Draft.updateMany(
    { entity: 'insights', 'data.topics': { $in: [id, topic._id] } },
    { $pull: { 'data.topics': { $in: [id, topic._id] } } }
  );
  await Topic.deleteOne({ _id: topic._id });
  await audit('delete', context, topic);
}

/** Set `order` from each id's position. Ids not listed keep their order. */
export async function reorderTopics(ids: string[], context: ActorContext = {}): Promise<void> {
  const found = await Topic.countDocuments({ _id: { $in: ids } });
  if (found !== new Set(ids).size) throw new NotFoundError('One or more topics');

  await Topic.bulkWrite(
    ids.map((id, order) => ({
      updateOne: { filter: { _id: new Types.ObjectId(id) }, update: { $set: { order } } },
    }))
  );
  await audit('reorder', context);
}
