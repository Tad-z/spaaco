import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { Insight, Office, Page, Person, PracticeArea } from '../../../src/models/index.js';
import { makeInsightDoc, makePersonDoc, makePracticeAreaDoc } from '../../support/factories.js';

/**
 * Admin search and the link picker (ADR-082). Role enforcement lives in
 * roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();
let token = '';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ role: 'comms_editor' })).token;
});

const get = (path: string): request.Test =>
  request(app).get(`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

describe('admin search', () => {
  it('finds a person by any part of their name, drafts included', async () => {
    await Person.create(
      makePersonDoc({ honorific: 'Dr.', firstName: 'Kolawole', lastName: 'Mayomix' })
    );

    const res = await get('/search?q=kolawole%20MAYOMIX');

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/search');
    expect(res.body.data.people).toEqual([
      expect.objectContaining({ title: 'Dr. Kolawole Mayomix', status: 'draft' }),
    ]);
    expect(res.body.data.people[0].path).toMatch(/^\/content\/people\/[0-9a-f]{24}$/);
  });

  it('finds page sections by their headline, naming the page and section', async () => {
    const res = await get('/search?q=leadership');

    expect(res.status).toBe(200);
    expect(res.body.data.pageSections).toContainEqual(
      expect.objectContaining({ pageKey: 'home', path: expect.stringMatching(/^\/pages\/home#/) })
    );
  });

  it('finds where a person shows and the posts they wrote (ADR-136)', async () => {
    const person = await Person.create(
      makePersonDoc({ honorific: 'Dr.', firstName: 'Kolawole', lastName: 'Mayomix' })
    );
    await Page.updateOne({ key: 'home' }, { $set: { 'leadershipSection.people': [person._id] } });
    await PracticeArea.create(makePracticeAreaDoc({ title: 'Disputes', lead: person._id }));
    const post = await Insight.create(
      makeInsightDoc({ title: 'ICLG chapter', coAuthors: [{ person: person._id }] })
    );

    const res = await get('/search?q=mayomix');

    expectToMatchContract(res, 'get', '/api/v1/admin/search');
    expect(res.body.data.placements).toEqual([
      expect.objectContaining({
        title: 'Home → Our People',
        subtitle: 'Shows Dr. Kolawole Mayomix',
      }),
      expect.objectContaining({
        title: 'Practice Areas → Disputes → Contacts',
        subtitle: 'Lead partner',
      }),
    ]);
    expect(res.body.data.insights).toEqual([
      expect.objectContaining({ id: post._id.toString(), subtitle: 'Co-author' }),
    ]);
  });

  it('refuses a one-letter query', async () => {
    expect((await get('/search?q=a')).status).toBe(400);
  });
});

describe('link targets', () => {
  it('lists pages with public paths, and flags a live page with nothing on it', async () => {
    await Office.updateMany({}, { status: 'draft' });

    const res = await get('/link-targets');

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/link-targets');
    const pages = res.body.data.pages as { path: string; isEmpty: boolean }[];
    expect(pages.find((page) => page.path === '/offices')?.isEmpty).toBe(true);
    expect(pages.find((page) => page.path === '/people')?.isEmpty).toBe(false);
    expect(res.body.data.sections).toContainEqual(
      expect.objectContaining({ path: '/about#story' })
    );
    expect(res.body.data.sections).toContainEqual(
      expect.objectContaining({ title: 'Home → Why choose us', path: '/#why-choose-us' })
    );
    expect(res.body.data.insights.length).toBeLessThanOrEqual(10);
  });

  it('narrows to one group and a query', async () => {
    const res = await get('/link-targets?type=practice_area&q=tax');

    expect(res.status).toBe(200);
    expect(res.body.data.pages).toEqual([]);
    expect(res.body.data.practiceAreas).toContainEqual(
      expect.objectContaining({ path: '/practice-areas/tax' })
    );
  });

  it('refuses an unknown type', async () => {
    expect((await get('/link-targets?type=bookings')).status).toBe(400);
  });
});
