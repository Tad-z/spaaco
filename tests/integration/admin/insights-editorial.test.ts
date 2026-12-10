import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import {
  makeDocumentMedia,
  makeInsightDoc,
  makeMedia,
  makePersonDoc,
} from '../../support/factories.js';
import { Insight, Media, Person } from '../../../src/models/index.js';

/**
 * Insights editorial (ADR-091 to ADR-094): post types, categories, the review
 * workflow, bulk actions and the unpublish options. Role enforcement lives in
 * roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();
let token = '';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  token = (await createTestUser({ roles: ['comms_editor'] })).token;
});

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

const admin = (method: Method, path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

const publish = (id: string): request.Test =>
  admin('post', `/content/insights/${id}/publish`).send({});

const livePost = (overrides = {}): Promise<{ _id: mongoose.Types.ObjectId; slug: string }> =>
  Insight.create(makeInsightDoc({ status: 'published', publishedAt: new Date(), ...overrides }));

describe('post types (ADR-091)', () => {
  it('creates an event whose type sets the format, and serves its details publicly', async () => {
    const created = await admin('post', '/content/insights').send({
      title: 'Breakfast seminar on the new tax rules',
      type: 'event',
      categories: ['events'],
      event: {
        startsAt: '2099-01-21T07:00:00.000Z',
        endsAt: '2099-01-21T09:30:00.000Z',
        venue: 'Victoria Island, Lagos',
        registrationUrl: 'https://example.com/register',
        closeRegistration: true,
      },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expectToMatchContract(created, 'post', '/api/v1/admin/content/insights');
    expect(created.body.data).toMatchObject({ type: 'event', format: 'article' });

    await publish(created.body.data.id).expect(200);
    const res = await request(app).get(`/api/v1/insights/${created.body.data.slug}`);

    expectToMatchContract(res, 'get', '/api/v1/insights/{slug}');
    expect(res.body.data.type).toBe('event');
    expect(res.body.data.event).toEqual({
      startsAt: '2099-01-21T07:00:00.000Z',
      endsAt: '2099-01-21T09:30:00.000Z',
      venue: 'Victoria Island, Lagos',
      registrationUrl: 'https://example.com/register',
      isPast: false,
    });
  });

  it('marks a past event and hides its registration link when registration closes', async () => {
    const post = await livePost({
      title: 'Annual Business Luncheon',
      type: 'event',
      event: {
        startsAt: new Date('2020-11-04T11:00:00Z'),
        endsAt: null,
        venue: 'Lagos',
        registrationUrl: 'https://example.com/register',
        closeRegistration: true,
      },
    });

    const res = await request(app).get(`/api/v1/insights/${post.slug}`);

    expect(res.body.data.event).toMatchObject({ isPast: true, registrationUrl: null });
  });

  it('refuses a format that contradicts the type', async () => {
    const res = await admin('post', '/content/insights').send({
      title: 'A video that says it is an article',
      type: 'video',
      format: 'article',
      videoUrl: 'https://youtu.be/abc',
      categories: ['articles'],
    });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'format' })])
    );
  });

  it('gives an external publication its link and, only when allowed, its PDF', async () => {
    const pdf = await Media.create(makeDocumentMedia());
    const created = await admin('post', '/content/insights').send({
      title: 'ICLG: Tax Laws and Regulations 2026, Nigeria chapter',
      type: 'external_publication',
      categories: ['articles'],
      externalUrl: 'https://iclg.com/practice-areas/tax',
      document: pdf._id.toString(),
      publication: { publisher: 'ICLG', shareDocument: false },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    await publish(created.body.data.id).expect(200);

    const hidden = await request(app).get(`/api/v1/insights/${created.body.data.slug}`);
    expect(hidden.body.data.cta).toEqual({
      label: 'Read on ICLG',
      url: 'https://iclg.com/practice-areas/tax',
    });
    expect(hidden.body.data.publication).toMatchObject({ publisher: 'ICLG', document: null });

    await Insight.updateOne(
      { _id: created.body.data.id },
      { $set: { 'publication.shareDocument': true } }
    );
    const shared = await request(app).get(`/api/v1/insights/${created.body.data.slug}`);
    expect(shared.body.data.publication.document).not.toBeNull();
  });

  it('links an announcement to a profile, a gallery to its event, and sets a share image', async () => {
    const partner = await Person.create(
      makePersonDoc({ lastName: 'Partner', status: 'published', publishedAt: new Date() })
    );
    const event = await livePost({ title: 'Annual Business Luncheon', type: 'event' });
    const image = await Media.create(makeMedia());

    const gallery = await livePost({
      title: 'Annual Business Luncheon: photos',
      type: 'gallery',
      linkedPost: event._id,
      linkedPerson: partner._id,
      seo: { title: 'Luncheon photos', description: null, ogImage: image._id },
    });

    const res = await request(app).get(`/api/v1/insights/${gallery.slug}`);
    expectToMatchContract(res, 'get', '/api/v1/insights/{slug}');
    expect(res.body.data.linkedPost).toMatchObject({ slug: event.slug, type: 'event' });
    expect(res.body.data.linkedPerson.slug).toBeDefined();
    expect(res.body.data.seo.title).toBe('Luncheon photos');
    expect(res.body.data.seo.ogImage).not.toBeNull();

    const back = await request(app).get(`/api/v1/insights/${event.slug}`);
    expect(back.body.data.linkedFrom).toEqual([
      expect.objectContaining({ slug: gallery.slug, type: 'gallery' }),
    ]);
  });
});
