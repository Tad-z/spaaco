import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { Award, Insight, Page, Person, PracticeArea } from '../../../src/models/index.js';
import { layoutSections } from '../../../src/constants/page-sections.js';

/** The Home editor's fields (ADR-084): per-slide hero copy, the event card, picked lists. */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;
const page = '/api/v1/admin/pages/home';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ role: 'super_admin' })).token;
});

const patchHome = async (body: Record<string, unknown>): Promise<request.Response> => {
  const read = await request(app).get(page).set('Authorization', auth());
  return request(app)
    .patch(page)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send(body);
};

const publishedIds = async (
  model: mongoose.Model<unknown>,
  count: number,
  filter: Record<string, unknown> = {}
): Promise<string[]> =>
  (
    await model
      .find({ status: 'published', ...filter })
      .sort({ order: -1 })
      .limit(count)
      .select('_id')
      .lean<{ _id: mongoose.Types.ObjectId }[]>()
  ).map((doc) => doc._id.toHexString());

const DAY = 24 * 60 * 60 * 1000;
const slide = (headline: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  image: null,
  alt: null,
  headline,
  paragraph: null,
  primaryButton: {
    label: 'Discuss a Mandate',
    href: 'action:mandate',
    kind: 'action',
    style: 'solid',
  },
  secondaryButton: null,
  hidden: false,
  showFrom: null,
  hideAfter: null,
  ...extra,
});

describe('the Home editor', () => {
  it('serves shown slides, the event card and the picked lists once published', async () => {
    const current = (await request(app).get(page).set('Authorization', auth())).body.data;
    const people = await publishedIds(Person as unknown as mongoose.Model<unknown>, 2);
    const areas = await publishedIds(PracticeArea as unknown as mongoose.Model<unknown>, 2);
    const badges = await publishedIds(Award as unknown as mongoose.Model<unknown>, 1);
    const pinned = await publishedIds(Insight as unknown as mongoose.Model<unknown>, 1, {
      categories: { $ne: 'pro_bono' },
    });

    const saved = await patchHome({
      hero: {
        ...current.hero,
        slides: [
          slide('Counsel Across Lagos, Abuja And Ibadan.'),
          slide('Hidden', { hidden: true }),
          slide('Expired', { hideAfter: new Date(Date.now() - DAY).toISOString() }),
          slide('Not yet', { showFrom: new Date(Date.now() + DAY).toISOString() }),
        ],
        carousel: {
          autoplay: false,
          intervalSeconds: 8,
          pauseOnHover: true,
          showArrows: false,
          showDots: true,
        },
      },
      eventFeature: {
        flyer: null,
        label: 'Upcoming event',
        title: '18th Annual Business Luncheon',
        caption: null,
        cta: null,
        hideAfter: new Date(Date.now() + DAY).toISOString(),
      },
      recognitionSection: { ...current.recognitionSection, badges },
      practiceSection: { ...current.practiceSection, areas },
      leadershipSection: { ...current.leadershipSection, people },
      insightsSection: { ...current.insightsSection, mode: 'pick', pinned },
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.data._expanded[people[0] ?? '']).toMatchObject({ kind: 'person' });

    await request(app).post(`${page}/publish`).set('Authorization', auth()).expect(200);
    const res = await request(app).get('/api/v1/pages/home');

    expectToMatchContract(res, 'get', '/api/v1/pages/{key}');
    const home = res.body.data;
    expect(home.hero.slides.map((s: { headline: string }) => s.headline)).toEqual([
      'Counsel Across Lagos, Abuja And Ibadan.',
    ]);
    expect(home.hero.carousel.intervalSeconds).toBe(8);
    expect(home.eventFeature.title).toBe('18th Annual Business Luncheon');
    expect(home.leadership.map((p: { id: string }) => p.id)).toEqual(people);
    expect(home.practiceAreas.map((a: { id: string }) => a.id)).toEqual(areas);
    expect(home.recognitionSection.badges).toHaveLength(1);
    expect(home.latestInsights).toHaveLength(1);
  });

  it('hides the event card by itself once its date has passed', async () => {
    await patchHome({
      eventFeature: {
        flyer: null,
        label: null,
        title: '18th Annual Business Luncheon',
        caption: null,
        cta: null,
        hideAfter: new Date(Date.now() - DAY).toISOString(),
      },
    });
    await request(app).post(`${page}/publish`).set('Authorization', auth()).expect(200);

    expect((await request(app).get('/api/v1/pages/home')).body.data.eventFeature).toBeNull();
  });

  it('still saves a page whose stored layout predates the event card', async () => {
    const old = layoutSections('home').filter((section) => section !== 'eventFeature');
    await Page.updateOne(
      { key: 'home' },
      { $set: { layout: old.map((section) => ({ section, hidden: false })) } }
    );
    const current = (await request(app).get(page).set('Authorization', auth())).body.data;

    const res = await patchHome({ aboutFirm: { ...current.aboutFirm, eyebrow: 'About the firm' } });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('refuses more practice-area tabs than fit beside the image', async () => {
    const current = (await request(app).get(page).set('Authorization', auth())).body.data;
    const ids = Array.from({ length: 7 }, () => new mongoose.Types.ObjectId().toHexString());

    const res = await patchHome({ practiceSection: { ...current.practiceSection, areas: ids } });

    expect(res.status).toBe(400);
  });
});
