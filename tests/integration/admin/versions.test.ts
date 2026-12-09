import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { PracticeArea, Version } from '../../../src/models/index.js';

/**
 * Version history (ADR-076), tested once for the mechanism every editable
 * record shares: the Home page stands for the singletons, the Tax practice
 * area for the content collections.
 */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ roles: ['super_admin'] })).token;
});

const page = '/api/v1/admin/pages/home';

const publishHero = async (title: string, note?: string): Promise<void> => {
  const read = await request(app).get(page).set('Authorization', auth());
  await request(app)
    .patch(page)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send({ hero: { ...read.body.data.hero, title } });
  const published = await request(app)
    .post(`${page}/publish`)
    .set('Authorization', auth())
    .send(note === undefined ? {} : { note });
  expect(published.status, JSON.stringify(published.body)).toBe(200);
};

const publicHeroTitle = async (): Promise<string> =>
  (await request(app).get('/api/v1/pages/home')).body.data.hero.title as string;

describe('page versions', () => {
  it('lists one version per publish, newest first, with who and the note', async () => {
    await publishHero('First', 'one');
    await publishHero('Second', 'two');
    await publishHero('Third');

    const res = await request(app).get(`${page}/versions`).set('Authorization', auth());

    expectToMatchContract(res, 'get', '/api/v1/admin/pages/{key}/versions');
    expect(res.body.data.map((v: { number: number }) => v.number)).toEqual([3, 2, 1]);
    expect(res.body.data[1].note).toBe('two');
    expect(res.body.data[0].publishedBy.username).toBeTypeOf('string');
    expect(res.body.meta.total).toBe(3);
  });

  it('returns one version with its content, as published', async () => {
    await publishHero('First');
    await publishHero('Second');

    const res = await request(app).get(`${page}/versions/1`).set('Authorization', auth());

    expectToMatchContract(res, 'get', '/api/v1/admin/pages/{key}/versions/{number}');
    expect(res.body.data.data.hero.title).toBe('First');
  });

  it('is a 404 for a number never published', async () => {
    const res = await request(app).get(`${page}/versions/9`).set('Authorization', auth());

    expect(res.status).toBe(404);
  });

  it('refuses a number that is not a positive integer', async () => {
    const res = await request(app).get(`${page}/versions/0`).set('Authorization', auth());

    expect(res.status).toBe(400);
  });

  it('restores an old version as a draft, leaving the site and the history alone', async () => {
    await publishHero('First');
    await publishHero('Second');

    const res = await request(app).post(`${page}/versions/1/restore`).set('Authorization', auth());

    expectToMatchContract(res, 'post', '/api/v1/admin/pages/{key}/versions/{number}/restore');
    expect(res.body.data.hero.title).toBe('First');
    expect(res.body.data.draftState.hasDraft).toBe(true);
    expect(await publicHeroTitle()).toBe('Second');
    expect(await Version.countDocuments({ entity: 'page', key: 'home' })).toBe(2);
  });

  it('restores and publishes, which adds a version', async () => {
    await publishHero('First');
    await publishHero('Second');

    await request(app)
      .post(`${page}/versions/1/restore`)
      .set('Authorization', auth())
      .send({ publish: true });

    expect(await publicHeroTitle()).toBe('First');
    const latest = await Version.findOne({ entity: 'page', key: 'home' }).sort({ number: -1 });
    expect(latest?.number).toBe(3);
    expect(latest?.note).toBe('Restored version 1');
  });
});

describe('settings and legal versions', () => {
  it('records a settings publish', async () => {
    const read = await request(app).get('/api/v1/admin/settings').set('Authorization', auth());
    await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', auth())
      .set('If-Match', String(read.body.data.revision))
      .send({ tagline: 'A new tagline.' });
    await request(app).post('/api/v1/admin/settings/publish').set('Authorization', auth());

    const res = await request(app)
      .get('/api/v1/admin/settings/versions/1')
      .set('Authorization', auth());

    expectToMatchContract(res, 'get', '/api/v1/admin/settings/versions/{number}');
    expect(res.body.data.data.tagline).toBe('A new tagline.');
  });

  it('records a legal page put live by its status', async () => {
    const legal = '/api/v1/admin/legal/terms';
    const read = await request(app).get(legal).set('Authorization', auth());
    await request(app)
      .put(legal)
      .set('Authorization', auth())
      .set('If-Match', String(read.body.data.revision))
      .send({ status: 'draft', title: 'Terms of Service', body: '<p>Withdrawn.</p>' });
    const again = await request(app).get(legal).set('Authorization', auth());
    await request(app)
      .put(legal)
      .set('Authorization', auth())
      .set('If-Match', String(again.body.data.revision))
      .send({ status: 'published', title: 'Terms of Service', body: '<p>Back.</p>' });

    const res = await request(app).get(`${legal}/versions`).set('Authorization', auth());

    expectToMatchContract(res, 'get', '/api/v1/admin/legal/{key}/versions');
    expect(res.body.data).toHaveLength(1);
    const one = await request(app).get(`${legal}/versions/1`).set('Authorization', auth());
    expectToMatchContract(one, 'get', '/api/v1/admin/legal/{key}/versions/{number}');
  });
});

describe('content versions', () => {
  const tax = async (): Promise<string> =>
    String((await PracticeArea.findOne({ slug: 'tax' }).lean())?._id);
  const item = (id: string): string => `/api/v1/admin/content/practice-areas/${id}`;

  const publishSummary = async (id: string, summary: string): Promise<void> => {
    const read = await request(app).get(item(id)).set('Authorization', auth());
    await request(app)
      .patch(item(id))
      .set('Authorization', auth())
      .set('If-Match', String(read.body.data.revision))
      .send({ summary });
    await request(app)
      .post(`${item(id)}/publish`)
      .set('Authorization', auth());
  };

  it('keeps each publish and restores an old one as a draft', async () => {
    const id = await tax();
    await publishSummary(id, 'Summary one.');
    await publishSummary(id, 'Summary two.');

    const list = await request(app)
      .get(`${item(id)}/versions`)
      .set('Authorization', auth());
    expectToMatchContract(list, 'get', '/api/v1/admin/content/practice-areas/{id}/versions');
    expect(list.body.data.map((v: { number: number }) => v.number)).toEqual([2, 1]);

    const one = await request(app)
      .get(`${item(id)}/versions/1`)
      .set('Authorization', auth());
    expectToMatchContract(
      one,
      'get',
      '/api/v1/admin/content/practice-areas/{id}/versions/{number}'
    );
    expect(one.body.data.data.summary).toBe('Summary one.');

    const restored = await request(app)
      .post(`${item(id)}/versions/1/restore`)
      .set('Authorization', auth());
    expectToMatchContract(
      restored,
      'post',
      '/api/v1/admin/content/practice-areas/{id}/versions/{number}/restore'
    );
    expect(restored.body.data.summary).toBe('Summary one.');
    expect(restored.body.data.draftState.hasDraft).toBe(true);
    expect((await PracticeArea.findById(id).lean())?.summary).toBe('Summary two.');
  });

  it('records the first publish of a new item', async () => {
    const created = await request(app)
      .post('/api/v1/admin/content/faqs')
      .set('Authorization', auth())
      .send({ question: 'Is this versioned?', answer: '<p>Yes.</p>' });
    const id = created.body.data.id as string;

    await request(app)
      .post(`/api/v1/admin/content/faqs/${id}/publish`)
      .set('Authorization', auth())
      .send({ note: 'First publish' });

    const versions = await Version.find({ entity: 'faqs', key: id }).lean();
    expect(versions.map((v) => [v.number, v.note])).toEqual([[1, 'First publish']]);
  });
});
