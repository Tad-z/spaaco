import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { Notification, Role } from '../../../src/models/index.js';

/**
 * Legal pages in numbered sections (ADR-089): the list, a new page from the
 * template, numbering that follows the sections' places, and approval
 * (ADR-090).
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
  token = (await createTestUser({ role: 'super_admin' })).token;
});

type Json = Record<string, unknown>;

/** The editable body: what a GET returns, minus the fields the server owns. */
const editable = (data: Json): Json => {
  const { id, key, revision, updatedAt, draftState, publishedAt, approval, ...rest } = data;
  return rest;
};

const getTerms = async (): Promise<Json> =>
  (await request(app).get('/api/v1/admin/legal/terms').set('Authorization', auth())).body
    .data as Json;

describe('GET /api/v1/admin/legal', () => {
  it('lists every legal page with its section count', async () => {
    const res = await request(app).get('/api/v1/admin/legal').set('Authorization', auth());

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/legal');
    expect(res.body.data).toEqual([
      expect.objectContaining({ key: 'privacy', sectionCount: 0 }),
      expect.objectContaining({ key: 'terms', sectionCount: 4, noindex: true }),
    ]);
  });
});

describe('POST /api/v1/admin/legal', () => {
  const create = (body: Json): request.Test =>
    request(app).post('/api/v1/admin/legal').set('Authorization', auth()).send(body);

  it('creates a draft Cookie Policy from the template, hidden from search engines', async () => {
    const res = await create({ key: 'cookies', title: 'Cookie Policy', template: 'cookie_policy' });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/admin/legal');
    expect(res.body.data).toMatchObject({ key: 'cookies', status: 'draft', noindex: true });
    expect(res.body.data.sections).toHaveLength(6);
    expect((await request(app).get('/api/v1/legal/cookies')).status).toBe(404);
  });

  it('copies a section of another page into the new one, references as plain numbers', async () => {
    const terms = await getTerms();
    const assistant = (terms.sections as Json[])[3]!;

    const res = await create({
      key: 'cookies',
      title: 'Cookie Policy',
      template: 'cookie_policy',
      copy: { from: 'terms', section: assistant.id, into: 2 },
    });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const copied = JSON.stringify(res.body.data.sections[1].blocks);
    expect(copied).not.toContain('{{ref:');
    expect(copied).toContain('Clause 3');
  });

  it('returns 400 for a template that does not exist', async () => {
    const res = await create({ key: 'cookies', title: 'Cookie Policy', template: 'modern' });

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'post', '/api/v1/admin/legal');
  });

  it('returns 409 for a key already in use', async () => {
    const res = await create({ key: 'terms', title: 'Terms again', template: 'blank' });

    expect(res.status).toBe(409);
    expectToMatchContract(res, 'post', '/api/v1/admin/legal');
  });
});

describe('numbered sections', () => {
  const put = (body: Json, revision: unknown): request.Test =>
    request(app)
      .put('/api/v1/admin/legal/terms')
      .set('Authorization', auth())
      .set('If-Match', String(revision))
      .send(body);

  it('renumbers sections, clauses and cross-references when a section is inserted', async () => {
    const terms = await getTerms();
    const sections = terms.sections as Json[];
    const inserted = {
      heading: 'Booking a Consultation',
      blocks: [{ type: 'paragraph', html: 'See clause {{ref:s3c2}}. <script>x</script>' }],
    };

    const saved = await put(
      { ...editable(terms), sections: [inserted, ...sections] },
      terms.revision
    );
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expectToMatchContract(saved, 'put', '/api/v1/admin/legal/{key}');

    const published = await request(app)
      .post('/api/v1/admin/legal/terms/publish')
      .set('Authorization', auth())
      .send({});
    expect(published.status).toBe(200);
    expect(published.body.data.publishedAt).toBeTypeOf('string');

    const res = await request(app).get('/api/v1/legal/terms');
    expectToMatchContract(res, 'get', '/api/v1/legal/{key}');
    const [first, , , legalInfo, assistant] = res.body.data.sections as Json[];
    expect(first).toMatchObject({ number: '1', anchor: 'section-1' });
    expect((first?.blocks as Json[])[0]).toEqual({
      type: 'paragraph',
      html: 'See clause <a href="#clause-4-2">4.2</a>. ',
    });
    expect(legalInfo).toMatchObject({
      number: '4',
      heading: 'Legal Information and No Lawyer-Client Relationship',
    });
    // "Clause 3 applies…" in the Assistant section now reads "Clause 4".
    expect(JSON.stringify(assistant)).toContain('Clause <a href=\\"#section-4\\">4</a>');
    expect(res.body.data.body).toContain('<h2 id="section-5">5. Automated Chat Assistant</h2>');
    expect(res.body.data.updatedAt).toBe(published.body.data.publishedAt);
  });

  it('lists each published version with its section count', async () => {
    const terms = await getTerms();
    await put({ ...editable(terms), title: 'Terms of Use' }, terms.revision).expect(200);
    await request(app)
      .post('/api/v1/admin/legal/terms/publish')
      .set('Authorization', auth())
      .send({})
      .expect(200);

    const res = await request(app)
      .get('/api/v1/admin/legal/terms/versions')
      .set('Authorization', auth());

    expectToMatchContract(res, 'get', '/api/v1/admin/legal/{key}/versions');
    expect(res.body.data[0]).toMatchObject({ sectionCount: 4, note: 'First published' });
  });

  it('returns 400 for a cross-reference to nothing on the page', async () => {
    const terms = await getTerms();
    const broken = {
      heading: 'Broken',
      blocks: [{ type: 'paragraph', html: 'See clause {{ref:nowhere}}.' }],
    };

    const res = await put(
      { ...editable(terms), sections: [...(terms.sections as Json[]), broken] },
      terms.revision
    );

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'put', '/api/v1/admin/legal/{key}');
    expect(res.body.error.details[0].path).toBe('sections.4.blocks.0');
  });
});

describe('approval (ADR-090)', () => {
  it('sends a change to an approver, who is told, and sends it back to the requester', async () => {
    const approver = await createTestUser({ role: 'comms_editor' });
    const approverId = approver.user._id.toHexString();

    const approvers = await request(app)
      .get('/api/v1/admin/legal/terms/approvers')
      .set('Authorization', auth());
    expectToMatchContract(approvers, 'get', '/api/v1/admin/legal/{key}/approvers');
    expect(approvers.body.data).toContainEqual({ id: approverId, name: 'Test User' });

    const sent = await request(app)
      .post('/api/v1/admin/legal/terms/approval')
      .set('Authorization', auth())
      .send({ approverId, note: 'Shortens retention.' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expectToMatchContract(sent, 'post', '/api/v1/admin/legal/{key}/approval');
    expect(sent.body.data.approval).toMatchObject({ approverId, note: 'Shortens retention.' });
    expect(await Notification.countDocuments({ user: approver.user._id })).toBe(1);

    const back = await request(app)
      .post('/api/v1/admin/legal/terms/approval/send-back')
      .set('Authorization', `Bearer ${approver.token}`)
      .send({ note: 'Keep the old period.' });
    expect(back.status).toBe(200);
    expectToMatchContract(back, 'post', '/api/v1/admin/legal/{key}/approval/send-back');
    expect(back.body.data.approval).toBeNull();

    const again = await request(app)
      .post('/api/v1/admin/legal/terms/approval/send-back')
      .set('Authorization', auth())
      .send({});
    expect(again.status).toBe(409);
  });

  it('returns 400 for an approver who cannot publish', async () => {
    const author = await createTestUser({ role: 'author' });

    const res = await request(app)
      .post('/api/v1/admin/legal/terms/approval')
      .set('Authorization', auth())
      .send({ approverId: author.user._id.toHexString() });

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'post', '/api/v1/admin/legal/{key}/approval');
  });

  it('returns 404 for approvers of a page that does not exist', async () => {
    const res = await request(app)
      .get('/api/v1/admin/legal/nowhere/approvers')
      .set('Authorization', auth());

    expect(res.status).toBe(404);
    expectToMatchContract(res, 'get', '/api/v1/admin/legal/{key}/approvers');
  });

  it('refuses a PUT that publishes or withdraws without publish_pages', async () => {
    await Role.create({ key: 'page_drafter', name: 'Page drafter', permissions: ['edit_pages'] });
    const drafter = await createTestUser({ role: 'page_drafter' });
    const terms = await getTerms();
    const put = (status: string): request.Test =>
      request(app)
        .put('/api/v1/admin/legal/terms')
        .set('Authorization', `Bearer ${drafter.token}`)
        .set('If-Match', String(terms.revision))
        .send({ ...editable(terms), status });

    expect((await put('draft')).status).toBe(403);
    // Editing a published page stages a draft, which stays open to editors.
    expect((await put('published')).status).toBe(200);
  });
});
