import type { TopicAdmin, TopicRef } from '../types/api.js';
import type { ITopic } from '../interfaces/topic.interface.js';

/** Topics (ADR-155). */

export const toTopicAdmin = (topic: ITopic & { postCount: number }): TopicAdmin => ({
  id: topic._id.toHexString(),
  name: topic.name,
  slug: topic.slug,
  order: topic.order,
  postCount: topic.postCount,
});

export const toTopicRef = (topic: Pick<ITopic, 'slug' | 'name'>): TopicRef => ({
  slug: topic.slug,
  name: topic.name,
});
