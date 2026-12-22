import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { makeInsightDoc, makePracticeAreaDoc } from '../../support/factories.js';
import { Insight, PracticeArea } from '../../../src/models/index.js';

/** Topics beside the practice areas (ADR-155). Role enforcement lives in roles.test.ts. */

setupTestDb();

const app = buildTestApp();
let token = '';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  token = (await createTestUser({ role: 'business_dev' })).token;
});

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

const admin = (method: Method, path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

const createTopic = async (name: string): Promise<string> => {
  const res = await admin('post', '/topics').send({ name });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.id as string;
};

const livePost = (overrides = {}): Promise<{ _id: mongoose.Types.ObjectId; slug: string }> =>
  Insight.create(makeInsightDoc({ status: 'published', publishedAt: new Date(), ...overrides }));

describe('topics (ADR-155)', () => {
  it('adds, renames and reorders topics, with post counts', async () => {
    const created = await admin('post', '/topics').send({ name: 'Data protection' });
    expectToMatchContract(created, 'post', '/api/v1/admin/topics');
    expect(created.body.data).toMatchObject({ slug: 'data-protection', order: 0, postCount: 0 });
    const energy = await createTopic('Energy');

    const renamed = await admin('patch', `/topics/${energy}`).send({ name: 'Energy transition' });
    expectToMatchContract(renamed, 'patch', '/api/v1/admin/topics/{id}');
    expect(renamed.body.data.slug).toBe('energy-transition');
    await admin('put', '/topics/order')
      .send({ ids: [energy, created.body.data.id as string] })
      .expect(204);

    const list = await admin('get', '/topics');
    expectToMatchContract(list, 'get', '/api/v1/admin/topics');
    expect(list.body.data.map((topic: { name: string }) => topic.name)).toEqual([
      'Energy transition',
      'Data protection',
    ]);
  });

  it('refuses a nameless topic, a post tagged with one that does not exist, and a missing id', async () => {
    const nameless = await admin('post', '/topics').send({ name: '' });
    const orphan = await admin('post', '/content/insights').send({
      title: 'Nowhere',
      categories: ['articles'],
      topics: ['665f1a2b3c4d5e6f70819293'],
    });
    const missing = await admin('patch', '/topics/665f1a2b3c4d5e6f70819293').send({ name: 'Gone' });

    expect(nameless.status).toBe(400);
    expect(orphan.status).toBe(400);
    expect(missing.status).toBe(404);
  });

  it('serves a post’s topics, filters the listing by one, and lists only topics in use', async () => {
    const used = await createTopic('Data protection');
    await createTopic('Unused');
    const post = await livePost({ topics: [new mongoose.Types.ObjectId(used)] });
    await livePost({ title: 'Untagged' });

    const topics = await request(app).get('/api/v1/topics');
    expectToMatchContract(topics, 'get', '/api/v1/topics');
    expect(topics.body.data).toEqual([{ slug: 'data-protection', name: 'Data protection' }]);

    const listing = await request(app).get('/api/v1/insights?topic=data-protection');
    expectToMatchContract(listing, 'get', '/api/v1/insights');
    expect(listing.body.data.map((card: { slug: string }) => card.slug)).toEqual([post.slug]);
    expect(listing.body.data[0].topics).toEqual(topics.body.data);

    const detail = await request(app).get(`/api/v1/insights/${post.slug}`);
    expectToMatchContract(detail, 'get', '/api/v1/insights/{slug}');
    expect(detail.body.data.topics).toEqual(topics.body.data);
  });

  it('finds posts by topic and the untagged ones, and removing a topic untags its posts', async () => {
    const topic = await createTopic('Data protection');
    const area = await PracticeArea.create(makePracticeAreaDoc());
    const tagged = await livePost({
      title: 'Tagged',
      topics: [new mongoose.Types.ObjectId(topic)],
    });
    await livePost({ title: 'In an area', practiceAreas: [area._id] });
    const untagged = await livePost({ title: 'Untagged' });

    const ids = async (query: string): Promise<string[]> => {
      const res = await admin('get', `/content/insights?${query}`);
      return (res.body.data as { id: string }[]).map((post) => post.id);
    };

    expect(await ids(`topic=${topic}`)).toEqual([tagged._id.toHexString()]);
    expect(await ids('untagged=true')).toEqual([untagged._id.toHexString()]);

    await admin('delete', `/topics/${topic}`).expect(204);
    expect((await Insight.findById(tagged._id).lean())?.topics).toEqual([]);
    expect(await ids('untagged=true')).toHaveLength(2);
  });
});
