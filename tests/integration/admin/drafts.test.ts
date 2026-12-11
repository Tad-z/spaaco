import mongoose from 'mongoose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { AuditLog, Draft, Insight, Media, PracticeArea } from '../../../src/models/index.js';
import { setRevalidator } from '../../../src/services/cache.service.js';
import { publishDueDrafts } from '../../../src/jobs/publish-scheduled.job.js';
import { makeMedia } from '../../support/factories.js';

/**
 * Drafts, publish and schedule (ADR-075), tested once for the mechanism every
 * editable record shares: a page stands for the singletons and the Tax
 * practice area for the content collections.
 */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;
const revalidated = vi.fn<(tags: readonly string[]) => Promise<void>>();

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ role: 'super_admin' })).token;
  revalidated.mockReset();
  revalidated.mockResolvedValue();
  setRevalidator({ revalidate: revalidated });
});

afterEach(() => {
  setRevalidator(undefined);
});

const page = '/api/v1/admin/pages/home';

const editHero = async (title: string): Promise<request.Response> => {
  const read = await request(app).get(page).set('Authorization', auth());
  return request(app)
    .patch(page)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send({ hero: { ...read.body.data.hero, title } });
};

const publicHeroTitle = async (): Promise<string> =>
  (await request(app).get('/api/v1/pages/home')).body.data.hero.title as string;

describe('a page draft', () => {
  it('is saved without touching the live page, and said so in draftState', async () => {
    const live = await publicHeroTitle();

    const saved = await editHero('A Draft Headline');

    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.data.hero.title).toBe('A Draft Headline');
    expect(saved.body.data.draftState).toMatchObject({ hasDraft: true, scheduledFor: null });
    expect(await publicHeroTitle()).toBe(live);
    expect(revalidated).not.toHaveBeenCalled();
  });

  it('goes live on publish, revalidating the frontend', async () => {
    await editHero('Published Headline');

    const res = await request(app).post(`${page}/publish`).set('Authorization', auth());

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/pages/{key}/publish');
    expect(res.body.data.draftState.hasDraft).toBe(false);
    expect(await publicHeroTitle()).toBe('Published Headline');
    expect(revalidated).toHaveBeenCalled();
    expect(await AuditLog.exists({ action: 'page.publish' })).toBeTruthy();
  });

  it('is dropped on discard, and the admin view returns to the live page', async () => {
    const live = await publicHeroTitle();
    await editHero('Thrown Away');

    const res = await request(app).delete(`${page}/draft`).set('Authorization', auth());

    expectToMatchContract(res, 'delete', '/api/v1/admin/pages/{key}/draft');
    expect(res.body.data.hero.title).toBe(live);
    expect(res.body.data.draftState.hasDraft).toBe(false);
  });

  it('keeps optimistic locking across draft saves', async () => {
    const read = await request(app).get(page).set('Authorization', auth());
    const stale = String(read.body.data.revision);
    await editHero('First');

    const res = await request(app)
      .patch(page)
      .set('Authorization', auth())
      .set('If-Match', stale)
      .send({ hero: { ...read.body.data.hero, title: 'Second' } });

    expect(res.status).toBe(409);
  });

  it('refuses to publish when there is nothing saved', async () => {
    const res = await request(app).post(`${page}/publish`).set('Authorization', auth());

    expect(res.status).toBe(409);
  });
});

describe('scheduling', () => {
  it('publishes when the time comes, and not before', async () => {
    await editHero('Monday Morning');
    const at = new Date(Date.now() + 60 * 60 * 1000);

    const res = await request(app)
      .post(`${page}/publish`)
      .set('Authorization', auth())
      .send({ at: at.toISOString() });

    expect(res.body.data.draftState.scheduledFor).toBe(at.toISOString());
    await publishDueDrafts(new Date());
    expect(await publicHeroTitle()).not.toBe('Monday Morning');

    await publishDueDrafts(new Date(at.getTime() + 1000));
    expect(await publicHeroTitle()).toBe('Monday Morning');
    expect(await Draft.countDocuments()).toBe(0);
  });

  it('can be cancelled for a post, keeping the draft (ADR-132)', async () => {
    const post = await Insight.findOne({ status: 'published' }).lean();
    const base = `/api/v1/admin/content/insights/${String(post?._id)}`;
    await request(app)
      .patch(base)
      .set('Authorization', auth())
      .set('If-Match', String(post?.revision))
      .send({ title: 'Maybe Later' });
    await request(app)
      .post(`${base}/publish`)
      .set('Authorization', auth())
      .send({ at: new Date(Date.now() + 60_000).toISOString() });

    const res = await request(app).delete(`${base}/schedule`).set('Authorization', auth());

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'delete', '/api/v1/admin/content/insights/{id}/schedule');
    expect(res.body.data.draftState).toMatchObject({ hasDraft: true, scheduledFor: null });
  });

  it('can put an unpublished item live for the first time', async () => {
    const created = await request(app)
      .post('/api/v1/admin/content/faqs')
      .set('Authorization', auth())
      .send({ question: 'Is this scheduled?', answer: '<p>Yes.</p>' });
    const id = created.body.data.id as string;
    const at = new Date(Date.now() + 60_000);

    const scheduled = await request(app)
      .post(`/api/v1/admin/content/faqs/${id}/publish`)
      .set('Authorization', auth())
      .send({ at: at.toISOString() });
    expectToMatchContract(scheduled, 'post', '/api/v1/admin/content/faqs/{id}/publish');
    expect(scheduled.body.data.status).toBe('draft');

    await publishDueDrafts(new Date(at.getTime() + 1000));
    const read = await request(app)
      .get(`/api/v1/admin/content/faqs/${id}`)
      .set('Authorization', auth());
    expect(read.body.data.status).toBe('published');
  });
});

describe('a content draft', () => {
  const tax = async (): Promise<{ id: string; revision: number }> => {
    const doc = await PracticeArea.findOne({ slug: 'tax' }).lean();
    return { id: String(doc?._id), revision: doc?.revision ?? 0 };
  };
  const item = (id: string): string => `/api/v1/admin/content/practice-areas/${id}`;

  it('stages edits to a live item, then applies them on publish', async () => {
    const { id, revision } = await tax();

    const saved = await request(app)
      .patch(item(id))
      .set('Authorization', auth())
      .set('If-Match', String(revision))
      .send({ summary: 'A staged summary.' });

    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.data.summary).toBe('A staged summary.');
    expect(saved.body.data.draftState.hasDraft).toBe(true);
    expect((await PracticeArea.findById(id).lean())?.summary).not.toBe('A staged summary.');

    await request(app)
      .post(`${item(id)}/publish`)
      .set('Authorization', auth());
    expect((await PracticeArea.findById(id).lean())?.summary).toBe('A staged summary.');
  });

  it('refuses an invalid edit when it is saved, not later at publish', async () => {
    const { id, revision } = await tax();

    const res = await request(app)
      .patch(item(id))
      .set('Authorization', auth())
      .set('If-Match', String(revision))
      .send({
        image: (
          await Media.create({
            ...makeMedia(),
            kind: 'document',
            mimeType: 'application/pdf',
            sizes: null,
            width: null,
            height: null,
            alt: null,
            focalPoint: null,
            title: 'A PDF',
          })
        )._id.toString(),
      });

    expect(res.status).toBe(400);
    expect(await Draft.countDocuments()).toBe(0);
  });

  it('is discarded on request', async () => {
    const { id, revision } = await tax();
    await request(app)
      .patch(item(id))
      .set('Authorization', auth())
      .set('If-Match', String(revision))
      .send({ summary: 'Never mind.' });

    const res = await request(app)
      .delete(`${item(id)}/draft`)
      .set('Authorization', auth());

    expectToMatchContract(res, 'delete', '/api/v1/admin/content/practice-areas/{id}/draft');
    expect(res.body.data.summary).not.toBe('Never mind.');
  });
});

describe('media in a draft', () => {
  it('counts as used, so it cannot be deleted from under the draft', async () => {
    const image = await Media.create(makeMedia({ alt: 'Only in a draft' }));
    const read = await request(app).get(page).set('Authorization', auth());
    await request(app)
      .patch(page)
      .set('Authorization', auth())
      .set('If-Match', String(read.body.data.revision))
      .send({ hero: { ...read.body.data.hero, images: [image._id.toString()] } });

    const usage = await request(app)
      .get(`/api/v1/admin/media/${image._id.toString()}`)
      .set('Authorization', auth());
    const deleted = await request(app)
      .delete(`/api/v1/admin/media/${image._id.toString()}`)
      .set('Authorization', auth());

    expect(usage.body.data.usedBy).toEqual([
      expect.objectContaining({ collection: 'pages', field: 'hero.images', label: 'home (draft)' }),
    ]);
    expect(deleted.status).toBe(409);
  });
});
