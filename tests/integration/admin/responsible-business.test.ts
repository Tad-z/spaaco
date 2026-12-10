import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { makeInsightDoc, makeMedia, makePersonDoc } from '../../support/factories.js';
import {
  Cause,
  Insight,
  Media,
  Partner,
  Person,
  Redirect,
  Story,
} from '../../../src/models/index.js';

/**
 * Responsible Business (ADR-121 to ADR-124): what the generic collection smoke
 * test does not reach. Role enforcement lives in roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();
let token = '';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  token = (await createTestUser()).token;
});

type Method = 'get' | 'post' | 'patch' | 'delete';

const admin = (method: Method, path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

const liveStory = (overrides: Record<string, unknown> = {}) =>
  Story.create({ title: 'Lagos Food Bank outreach', status: 'published', ...overrides });

const editPage = async (key: string, body: Record<string, unknown>): Promise<void> => {
  const read = await admin('get', `/pages/${key}`);
  await admin('patch', `/pages/${key}`)
    .set('If-Match', String(read.body.data.revision))
    .send(body)
    .expect(200);
  await admin('post', `/pages/${key}/publish`).send({}).expect(200);
};

describe('public stories (ADR-121)', () => {
  it('lists live stories newest first, filtered by cause and year', async () => {
    const food = await Cause.create({ name: 'Food security', status: 'published' });
    await liveStory({ startDate: new Date('2026-12-12'), causes: [food._id] });
    await liveStory({ title: 'Adopt a School 2025', startDate: new Date('2025-03-01') });
    await Story.create({ title: 'Draft story', startDate: new Date('2027-01-01') });

    const all = await request(app).get('/api/v1/stories');
    expectToMatchContract(all, 'get', '/api/v1/stories');
    expect(all.body.data.map((s: { title: string }) => s.title)).toEqual([
      'Lagos Food Bank outreach',
      'Adopt a School 2025',
    ]);
    expect(all.body.data[0].causes).toEqual([{ slug: 'food-security', name: 'Food security' }]);

    const byCause = await request(app).get('/api/v1/stories?cause=food-security');
    expect(byCause.body.meta.total).toBe(1);
    const byYear = await request(app).get('/api/v1/stories?year=2025');
    expect(byYear.body.data.map((s: { title: string }) => s.title)).toEqual([
      'Adopt a School 2025',
    ]);

    expect((await request(app).get('/api/v1/stories?year=abc')).status).toBe(400);
  });

  it('serves a story with its sections, the first photo as the cover', async () => {
    const photo = await Media.create(makeMedia());
    const partner = await Partner.create({
      name: 'Lagos Food Bank Initiative',
      website: 'https://lagosfoodbank.org',
      status: 'published',
    });
    await liveStory({
      gallery: [{ image: photo._id, caption: 'Packing food' }],
      partners: [partner._id],
      links: [{ label: 'Visit Website', url: 'https://lagosfoodbank.org' }],
      videos: [{ url: 'https://www.instagram.com/p/example/', caption: 'The day' }],
      impact: [{ label: 'Households reached', value: 1250 }],
    });

    const res = await request(app).get('/api/v1/stories/lagos-food-bank-outreach');
    expectToMatchContract(res, 'get', '/api/v1/stories/{slug}');
    expect(res.body.data.cover.url).toBe(photo.url);
    expect(res.body.data.gallery[0].caption).toBe('Packing food');
    expect(res.body.data.partners[0].name).toBe('Lagos Food Bank Initiative');
    expect(res.body.data.videos[0]).toMatchObject({ video: null, caption: 'The day' });

    expect((await request(app).get('/api/v1/stories/nothing-here')).status).toBe(404);
  });

  it('refuses a video that is both an upload and a link, or neither', async () => {
    const res = await admin('post', '/content/stories').send({
      title: 'A story',
      videos: [{ caption: 'No source' }],
    });
    expect(res.status).toBe(400);
  });

  it('shows a story under Community on the profiles of the people involved', async () => {
    const person = await Person.create(makePersonDoc({ status: 'published', slug: 'ada-nwosu' }));
    await liveStory({ people: [person._id] });
    await Story.create({ title: 'Not live yet', people: [person._id] });

    const res = await request(app).get('/api/v1/people/ada-nwosu');
    expectToMatchContract(res, 'get', '/api/v1/people/{slug}');
    expect(res.body.data.community.map((s: { title: string }) => s.title)).toEqual([
      'Lagos Food Bank outreach',
    ]);
  });
});

describe('the landing and Home (ADR-123)', () => {
  beforeEach(async () => {
    await runSeed();
  });

  it('totals each impact measure over live stories and features a story, also on Home', async () => {
    const featured = await liveStory({
      impact: [
        { label: 'Households reached', value: 1250 },
        { label: 'Volunteers', value: 35 },
      ],
    });
    await liveStory({
      title: 'Earlier outreach',
      impact: [{ label: 'Households reached', value: 3630 }],
    });
    await Story.create({ title: 'Draft', impact: [{ label: 'Households reached', value: 999 }] });

    await editPage('responsible-business', {
      impactSummary: { measures: ['Households reached', 'Volunteers', 'Food packs given'] },
      featuredStory: { story: featured._id.toHexString(), showOnHome: true },
    });

    const landing = await request(app).get('/api/v1/pages/responsible-business');
    expectToMatchContract(landing, 'get', '/api/v1/pages/{key}');
    expect(landing.body.data.impactSummary.items).toEqual([
      { label: 'Households reached', total: 4880 },
      { label: 'Volunteers', total: 35 },
      { label: 'Food packs given', total: 0 },
    ]);
    expect(landing.body.data.featuredStory.slug).toBe(featured.slug);

    const home = await request(app).get('/api/v1/pages/home');
    expectToMatchContract(home, 'get', '/api/v1/pages/{key}');
    expect(home.body.data.featuredStory.slug).toBe(featured.slug);
  });

  it('keeps the story off Home when the editor does not tick it', async () => {
    const featured = await liveStory();
    await editPage('responsible-business', {
      featuredStory: { story: featured._id.toHexString(), showOnHome: false },
    });

    const home = await request(app).get('/api/v1/pages/home');
    expect(home.body.data.featuredStory).toBeNull();
  });
});

describe('pro bono highlights (ADR-122)', () => {
  it('refuses a highlight that names the client, saying what looked like a name', async () => {
    const res = await admin('post', '/content/pro-bono').send({
      title: 'Securing a family home after probate delays',
      summary:
        'We helped Mrs Bello, a widow, obtain letters of administration and keep the family home.',
      year: 2026,
    });

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.error)).toContain('Mrs Bello');
  });
});

describe('tagging and moving (ADR-124)', () => {
  it('tags stories with a cause, keeping their existing ones', async () => {
    const [food, environment] = await Cause.create([
      { name: 'Food security' },
      { name: 'Environment' },
    ]);
    const story = await liveStory({ causes: [food!._id] });

    const res = await admin('post', '/stories/tag').send({
      stories: [story._id.toHexString()],
      cause: environment!._id.toHexString(),
    });
    expectToMatchContract(res, 'post', '/api/v1/admin/stories/tag');
    expect(res.body.data.updated).toBe(1);

    const stored = await Story.findById(story._id).lean();
    expect(stored?.causes.map(String)).toEqual([String(food!._id), String(environment!._id)]);

    const bad = await admin('post', '/stories/tag').send({ stories: [story._id.toHexString()] });
    expect(bad.status).toBe(400);
  });

  it('lists CSR-looking posts and moves one into a live story with a redirect', async () => {
    const photo = await Media.create(makeMedia());
    const insight = await Insight.create(
      makeInsightDoc({
        title: 'Adopt a School 2024',
        slug: 'adopt-a-school-2024',
        body: '<p>The day.</p>',
        gallery: [photo._id],
        status: 'published',
        publishedAt: new Date('2024-05-10'),
      })
    );
    await Insight.create(makeInsightDoc({ title: 'Tax update', status: 'published' }));

    const candidates = await admin('get', '/stories/move-candidates');
    expectToMatchContract(candidates, 'get', '/api/v1/admin/stories/move-candidates');
    expect(candidates.body.data.map((c: { title: string }) => c.title)).toEqual([
      'Adopt a School 2024',
    ]);

    const moved = await admin(
      'post',
      `/stories/move-from-insight/${insight._id.toHexString()}`
    ).send({
      redirect: true,
      removeFromInsights: true,
    });
    expect(moved.status, JSON.stringify(moved.body)).toBe(201);
    expectToMatchContract(moved, 'post', '/api/v1/admin/stories/move-from-insight/{id}');
    expect(moved.body.data).toMatchObject({
      slug: 'adopt-a-school-2024',
      status: 'published',
      startDate: '2024-05-10',
      gallery: [{ image: photo._id.toHexString(), caption: null }],
    });

    expect((await Insight.findById(insight._id).lean())?.status).toBe('draft');
    expect(await Redirect.findOne({ from: '/insights/adopt-a-school-2024' }).lean()).toMatchObject({
      to: '/responsible-business/adopt-a-school-2024',
    });

    const again = await admin(
      'post',
      `/stories/move-from-insight/${insight._id.toHexString()}`
    ).send({});
    expect(again.status).toBe(409);
    const missing = await admin(
      'post',
      `/stories/move-from-insight/${new mongoose.Types.ObjectId().toHexString()}`
    ).send({});
    expect(missing.status).toBe(404);
  });
});
