import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { Insight, Person, PracticeArea } from '../../../src/models/index.js';

/** Practice areas from the template, key contacts in step with profiles, duplicate, archive (ADR-086). */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;
const admin = '/api/v1/admin/content';

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ roles: ['super_admin'] })).token;
});

const publishedPersonId = async (): Promise<string> => {
  const person = await Person.findOne({ status: 'published' }).select('_id').lean();
  return String(person?._id);
};

const areasOf = async (personId: string): Promise<string[]> =>
  ((await Person.findById(personId).select('practiceAreas').lean())?.practiceAreas ?? []).map(
    String
  );

/** Save a change to a live item (staged) and publish it. */
const editLive = async (
  collection: string,
  id: string,
  body: Record<string, unknown>
): Promise<void> => {
  const read = await request(app).get(`${admin}/${collection}/${id}`).set('Authorization', auth());
  const saved = await request(app)
    .patch(`${admin}/${collection}/${id}`)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send(body);
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  await request(app)
    .post(`${admin}/${collection}/${id}/publish`)
    .set('Authorization', auth())
    .expect(200);
};

describe('a practice area from the template', () => {
  it('is created from a name, shares its key contacts with their profiles, and pins posts', async () => {
    const personId = await publishedPersonId();
    const insight = await Insight.findOne({ status: 'published', categories: { $ne: 'pro_bono' } })
      .select('_id')
      .lean();
    const insightId = String(insight?._id);

    const created = await request(app)
      .post(`${admin}/practice-areas`)
      .set('Authorization', auth())
      .send({ title: 'Aviation', keyContacts: [personId], pinnedPublications: [insightId] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.data.id as string;
    expect(created.body.data.shortLabel).toBe('Aviation');
    expect(created.body.data.coreServices).toHaveLength(1);
    expect(await areasOf(personId)).toContain(id);

    await request(app).post(`${admin}/practice-areas/${id}/publish`).set('Authorization', auth());
    const res = await request(app).get('/api/v1/practice-areas/aviation');
    expectToMatchContract(res, 'get', '/api/v1/practice-areas/{slug}');
    expect(res.body.data.keyContacts.map((p: { id: string }) => p.id)).toEqual([personId]);
    expect(res.body.data.lead.id).toBe(personId);
    expect(res.body.data.recentPublications[0].id).toBe(insightId);

    // Removing them here takes the area off their profile.
    await editLive('practice-areas', id, { keyContacts: [] });
    expect(await areasOf(personId)).not.toContain(id);

    // And a profile that drops the area drops out of its key contacts.
    await editLive('practice-areas', id, { keyContacts: [personId] });
    const remaining = (await areasOf(personId)).filter((area) => area !== id);
    await editLive('people', personId, { practiceAreas: remaining });
    const area = await PracticeArea.findById(id).select('keyContacts').lean();
    expect(area?.keyContacts ?? []).toHaveLength(0);
  });
});

describe('duplicating a practice area', () => {
  it('makes a draft copy of the content', async () => {
    const source = await PracticeArea.findOne({ status: 'published' }).lean();

    const res = await request(app)
      .post(`${admin}/practice-areas/${String(source?._id)}/duplicate`)
      .set('Authorization', auth())
      .send({ title: 'Aviation and Space' });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/admin/content/practice-areas/{id}/duplicate');
    expect(res.body.data).toMatchObject({
      title: 'Aviation and Space',
      slug: 'aviation-and-space',
      status: 'draft',
      overview: source?.overview ?? null,
      keyContacts: [],
    });
  });

  it('needs a name', async () => {
    const source = await PracticeArea.findOne().select('_id').lean();

    const res = await request(app)
      .post(`${admin}/practice-areas/${String(source?._id)}/duplicate`)
      .set('Authorization', auth())
      .send({});

    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown area', async () => {
    const res = await request(app)
      .post(`${admin}/practice-areas/${new mongoose.Types.ObjectId().toHexString()}/duplicate`)
      .set('Authorization', auth())
      .send({ title: 'Aviation' });

    expect(res.status).toBe(404);
  });
});

describe('archiving a practice area', () => {
  it('takes it off the site with a redirect, and publishing restores it', async () => {
    const area = await PracticeArea.findOne({ status: 'published' }).select('_id slug').lean();
    const path = `/practice-areas/${String(area?.slug)}`;

    const res = await request(app)
      .post(`${admin}/practice-areas/${String(area?._id)}/archive`)
      .set('Authorization', auth())
      .send({});

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/content/practice-areas/{id}/archive');
    expect(res.body.data.status).toBe('draft');
    await request(app).get(`/api/v1${path}`).expect(404);
    const redirect = await request(app).get(`/api/v1/redirects/resolve?path=${path}`);
    expect(redirect.body.data.to).toBe('/practice-areas');

    // Archiving it again is a conflict: it is no longer live.
    await request(app)
      .post(`${admin}/practice-areas/${String(area?._id)}/archive`)
      .set('Authorization', auth())
      .expect(409);

    await request(app)
      .post(`${admin}/practice-areas/${String(area?._id)}/publish`)
      .set('Authorization', auth())
      .expect(200);
    await request(app).get(`/api/v1/redirects/resolve?path=${path}`).expect(404);
  });
});
