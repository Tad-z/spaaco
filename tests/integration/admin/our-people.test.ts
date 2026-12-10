import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import {
  makeDocumentMedia,
  makeInsightDoc,
  makePersonDoc,
  makePracticeAreaDoc,
} from '../../support/factories.js';
import {
  GuestAuthor,
  Insight,
  Media,
  Page,
  Person,
  PracticeArea,
  Redirect,
} from '../../../src/models/index.js';

/**
 * Our People (ADR-087): directory groups and card options, profile recognition
 * and publications, the leaver flow and guest authors. Role enforcement lives
 * in roles.test.ts.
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

const admin = (method: 'get' | 'post' | 'patch' | 'delete', path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

const livePerson = (overrides = {}): Promise<{ _id: mongoose.Types.ObjectId; slug: string }> =>
  Person.create(makePersonDoc({ status: 'published', publishedAt: new Date(), ...overrides }));

describe('the People directory settings', () => {
  beforeEach(async () => {
    await runSeed();
  });

  it('serves the groups in the firm’s order and words, and the card options', async () => {
    const read = await admin('get', '/pages/people');
    const directorySection = {
      ...read.body.data.directorySection,
      groups: [
        { value: 'management', label: 'Management' },
        { value: 'partner', label: 'Partners' },
        { value: 'consultant', label: 'Of Counsel' },
        { value: 'associate', label: 'Associates' },
      ],
      card: { showTitle: true, showPracticeAreas: false },
    };

    const saved = await admin('patch', '/pages/people')
      .set('If-Match', String(read.body.data.revision))
      .send({ directorySection });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await admin('post', '/pages/people/publish');

    const res = await request(app).get('/api/v1/pages/people');
    expectToMatchContract(res, 'get', '/api/v1/pages/{key}');
    expect(res.body.data.roleFilters.map((tab: { label: string }) => tab.label)).toEqual([
      'Management',
      'Partners',
      'Of Counsel',
      'Associates',
    ]);
    expect(res.body.data.directoryCard).toEqual({ showTitle: true, showPracticeAreas: false });
  });

  it('refuses a group listed twice', async () => {
    const read = await admin('get', '/pages/people');
    const group = { value: 'partner', label: 'Partners' };
    const res = await admin('patch', '/pages/people')
      .set('If-Match', String(read.body.data.revision))
      .send({
        directorySection: {
          ...read.body.data.directorySection,
          groups: [group, group, group, group],
        },
      });

    expect(res.status).toBe(400);
  });
});

describe('a profile’s recognition and publications', () => {
  it('shows ranking quotes and a publication with its publisher, year and PDF', async () => {
    const pdf = await Media.create(makeDocumentMedia());
    const person = await livePerson({
      recognition: [
        { quote: 'A leading arbitration practitioner.', source: 'Chambers', year: 2026 },
      ],
      publications: [
        {
          title: 'Arbitration in Nigeria',
          publisher: 'Global Arbitration Review',
          year: 2026,
          document: pdf._id,
        },
      ],
    });

    const res = await request(app).get(`/api/v1/people/${person.slug}`);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/people/{slug}');
    expect(res.body.data.recognition).toEqual([
      { quote: 'A leading arbitration practitioner.', source: 'Chambers', year: 2026 },
    ]);
    expect(res.body.data.publications[0]).toMatchObject({
      publisher: 'Global Arbitration Review',
      year: 2026,
      document: { url: pdf.url, mimeType: 'application/pdf' },
    });
  });
});

describe('marking someone as a leaver', () => {
  it('summarises, then hides them, keeps their name on posts, clears their slots and redirects', async () => {
    const person = await livePerson({ honorific: 'Dr.', featuredInLeadership: true });
    const area = await PracticeArea.create(makePracticeAreaDoc({ lead: person._id }));
    const post = await Insight.create(makeInsightDoc({ author: person._id }));
    await Page.collection.insertOne({ key: 'home', leadershipSection: { people: [person._id] } });

    const summary = await admin('get', `/people/${String(person._id)}/leave`);
    expect(summary.status).toBe(200);
    expectToMatchContract(summary, 'get', '/api/v1/admin/people/{id}/leave');
    expect(summary.body.data).toMatchObject({ insights: 1, onHome: true, leftAt: null });

    const res = await admin('post', `/people/${String(person._id)}/leave`).send({
      posts: 'keep_name',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/people/{id}/leave');
    expect(res.body.data).toMatchObject({ status: 'draft', featuredInLeadership: false });
    expect(res.body.data.leftAt).not.toBeNull();

    expect((await request(app).get(`/api/v1/people/${person.slug}`)).status).toBe(404);
    expect(await Insight.findById(post._id).lean()).toMatchObject({
      author: null,
      authorName: 'Dr. Ada Nwosu',
    });
    expect((await PracticeArea.findById(area._id).lean())?.lead).toBeNull();
    const home = await Page.collection.findOne({ key: 'home' });
    expect(home?.leadershipSection).toEqual({ people: [] });
    expect(await Redirect.findOne({ from: `/people/${person.slug}` }).lean()).toMatchObject({
      to: '/people',
    });

    // Publishing the profile again brings them back, and their address with them.
    await admin('post', `/content/people/${String(person._id)}/publish`);
    expect((await Person.findById(person._id).lean())?.leftAt).toBeNull();
    expect(await Redirect.countDocuments({ from: `/people/${person.slug}` })).toBe(0);
  });

  it('moves their posts to someone else', async () => {
    const leaver = await livePerson();
    const heir = await livePerson({ firstName: 'Tunde', lastName: 'Bello' });
    const post = await Insight.create(
      makeInsightDoc({ coAuthors: [{ person: leaver._id, name: null, photo: null }] })
    );

    const res = await admin('post', `/people/${String(leaver._id)}/leave`).send({
      posts: 'reassign',
      reassignTo: String(heir._id),
    });

    expect(res.status).toBe(200);
    const moved = await Insight.findById(post._id).lean();
    expect(String(moved?.coAuthors?.[0]?.person)).toBe(String(heir._id));
  });

  it('needs someone to move the posts to, and 404s an unknown profile', async () => {
    const person = await livePerson();
    const missing = await admin('post', `/people/${String(person._id)}/leave`).send({
      posts: 'reassign',
    });
    expect(missing.status).toBe(400);

    const unknown = await admin('get', '/people/665f1a2b3c4d5e6f70819293/leave');
    expect(unknown.status).toBe(404);
  });
});

describe('guest authors', () => {
  it('adds one, counts their posts, and refuses a blank byline', async () => {
    await Insight.create(makeInsightDoc({ authorName: '[Guest author name]' }));

    const created = await admin('post', '/guest-authors').send({
      name: '[Guest author name]',
      organisation: '[Organisation]',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expectToMatchContract(created, 'post', '/api/v1/admin/guest-authors');
    expect(created.body.data.posts).toBe(1);

    const listed = await admin('get', '/guest-authors');
    expectToMatchContract(listed, 'get', '/api/v1/admin/guest-authors');
    expect(listed.body.data).toHaveLength(1);

    expect((await admin('post', '/guest-authors').send({ name: ' ' })).status).toBe(400);
  });

  it('renames their bylines with them, and 404s an unknown one', async () => {
    const post = await Insight.create(makeInsightDoc({ authorName: 'Old Byline' }));
    const guest = await GuestAuthor.create({ name: 'Old Byline' });

    const res = await admin('patch', `/guest-authors/${String(guest._id)}`).send({
      name: 'New Byline',
    });
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'patch', '/api/v1/admin/guest-authors/{id}');
    expect((await Insight.findById(post._id).lean())?.authorName).toBe('New Byline');

    const unknown = await admin('patch', '/guest-authors/665f1a2b3c4d5e6f70819293').send({
      name: 'Anyone',
    });
    expect(unknown.status).toBe(404);
  });

  it('links one to a profile: their posts move to it and the guest goes', async () => {
    const person = await livePerson();
    const post = await Insight.create(makeInsightDoc({ authorName: '[Guest author name]' }));
    const guest = await GuestAuthor.create({ name: '[Guest author name]' });

    const res = await admin('post', `/guest-authors/${String(guest._id)}/link`).send({
      person: String(person._id),
    });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/guest-authors/{id}/link');
    expect(res.body.data).toEqual({ posts: 1, guestAuthor: null });
    expect(await Insight.findById(post._id).lean()).toMatchObject({
      author: person._id,
      authorName: null,
    });
    expect(await GuestAuthor.countDocuments()).toBe(0);
  });
});
