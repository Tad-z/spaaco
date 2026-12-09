import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { makePracticeAreaDoc } from '../../support/factories.js';
import { PracticeArea, Redirect } from '../../../src/models/index.js';

/**
 * Redirects (ADR-083): CRUD, the public resolve with its visit count, and the
 * 301 a live rename leaves behind. Role enforcement lives in roles.test.ts.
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

describe('managing redirects', () => {
  it('adds one with its path normalised, and lists it with its visits', async () => {
    const created = await admin('post', '/redirects').send({
      from: 'https://spaajibade.com/Our-Team/?ref=old',
      to: '/people',
      note: 'The old WordPress team page',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expectToMatchContract(created, 'post', '/api/v1/admin/redirects');
    expect(created.body.data).toMatchObject({ from: '/our-team', to: '/people', type: 301 });

    const listed = await admin('get', '/redirects');
    expect(listed.status).toBe(200);
    expectToMatchContract(listed, 'get', '/api/v1/admin/redirects');
    expect(listed.body.data[0]).toMatchObject({ source: 'manual', hitsLast30Days: 0 });
  });

  it('refuses a target that is neither a path nor a web address', async () => {
    const res = await admin('post', '/redirects').send({ from: '/old', to: 'javascript:alert(1)' });
    expect(res.status).toBe(400);
  });

  it('refuses a loop, and collapses a chain into one hop', async () => {
    await admin('post', '/redirects').send({ from: '/b', to: '/c' });

    const loop = await admin('post', '/redirects').send({ from: '/c', to: '/b' });
    expect(loop.status).toBe(400);

    const chained = await admin('post', '/redirects').send({ from: '/a', to: '/b' });
    expect(chained.body.data.to).toBe('/c');

    // Moving /c on rewrites both redirects that led there.
    await admin('post', '/redirects').send({ from: '/c', to: '/d' });
    const targets = await Redirect.find().sort({ from: 1 }).lean();
    expect(targets.map((row) => `${row.from}→${row.to}`)).toEqual(['/a→/d', '/b→/d', '/c→/d']);
  });

  it('changes and removes one, and 404s an unknown id', async () => {
    const created = await admin('post', '/redirects').send({ from: '/old', to: '/new' });
    const id: string = created.body.data.id;

    const patched = await admin('patch', `/redirects/${id}`).send({ type: 302 });
    expect(patched.status).toBe(200);
    expectToMatchContract(patched, 'patch', '/api/v1/admin/redirects/{id}');
    expect(patched.body.data.type).toBe(302);

    expect((await admin('delete', `/redirects/${id}`)).status).toBe(204);
    expect((await admin('patch', `/redirects/${id}`).send({ type: 301 })).status).toBe(404);
  });
});

describe('resolving a path', () => {
  it('answers the target and counts the visit, without making the visitor wait', async () => {
    await admin('post', '/redirects').send({ from: '/our-team', to: '/people' });

    const res = await request(app).get('/api/v1/redirects/resolve?path=/Our-Team/');
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/redirects/resolve');
    expect(res.body.data).toEqual({ to: '/people', type: 301 });
    expect(res.headers['cache-control']).toBe('no-store');

    await request(app).get('/api/v1/redirects/resolve?path=/our-team');
    await vi.waitFor(async () => {
      const listed = await admin('get', '/redirects');
      expect(listed.body.data[0].hitsLast30Days).toBe(2);
    });
  });

  it('is a 404 when the path has no redirect, and a 400 without a path', async () => {
    const missing = await request(app).get('/api/v1/redirects/resolve?path=/nowhere');
    expect(missing.status).toBe(404);
    expectToMatchContract(missing, 'get', '/api/v1/redirects/resolve');

    expect((await request(app).get('/api/v1/redirects/resolve')).status).toBe(400);
  });
});

describe('renaming something live', () => {
  const rename = async (id: string, slug: string): Promise<void> => {
    const path = `/content/practice-areas/${id}`;
    const read = await admin('get', path);
    const saved = await admin('patch', path)
      .set('If-Match', String(read.body.data.revision))
      .send({ slug });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const published = await admin('post', `${path}/publish`);
    expect(published.status, JSON.stringify(published.body)).toBe(200);
  };

  it('leaves a 301 from the old address on publish, with no chain and no loop', async () => {
    const area = await PracticeArea.create(makePracticeAreaDoc({ status: 'published' }));
    const id = area._id.toHexString();

    await rename(id, 'tax-and-revenue');
    expect(await Redirect.findOne({ from: '/practice-areas/tax' }).lean()).toMatchObject({
      to: '/practice-areas/tax-and-revenue',
      source: 'auto',
      type: 301,
    });

    await rename(id, 'taxation');
    const after = await Redirect.find().sort({ from: 1 }).lean();
    expect(after.map((row) => `${row.from}→${row.to}`)).toEqual([
      '/practice-areas/tax→/practice-areas/taxation',
      '/practice-areas/tax-and-revenue→/practice-areas/taxation',
    ]);

    // Back to the first name: its old redirect would now loop, so it goes.
    await rename(id, 'tax');
    const back = await Redirect.find().sort({ from: 1 }).lean();
    expect(back.map((row) => `${row.from}→${row.to}`)).toEqual([
      '/practice-areas/tax-and-revenue→/practice-areas/tax',
      '/practice-areas/taxation→/practice-areas/tax',
    ]);
  });

  it('leaves nothing behind when the item was never live', async () => {
    const area = await PracticeArea.create(makePracticeAreaDoc());
    const path = `/content/practice-areas/${area._id.toHexString()}`;
    await admin('patch', path).set('If-Match', '0').send({ slug: 'tax-and-revenue' });

    expect(await Redirect.countDocuments()).toBe(0);
  });
});
