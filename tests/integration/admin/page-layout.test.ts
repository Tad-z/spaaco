import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { Trash } from '../../../src/models/index.js';
import { layoutSections } from '../../../src/constants/page-sections.js';

/** Section layout (ADR-078), on the Home page. */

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

const page = '/api/v1/admin/pages/home';
// Home's own sections and the shared FAQs and closing banner (ADR-136).
const HOME = layoutSections('home');

interface Item {
  section: string;
  hidden: boolean;
}

const saveLayout = async (layout: Item[]): Promise<request.Response> => {
  const read = await request(app).get(page).set('Authorization', auth());
  return request(app)
    .patch(page)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send({ layout });
};

const publish = (): request.Test =>
  request(app).post(`${page}/publish`).set('Authorization', auth());

const publicHome = async (): Promise<request.Response> => request(app).get('/api/v1/pages/home');

describe('a page layout', () => {
  it('reads as every section in order, all shown, until one is saved', async () => {
    const admin = await request(app).get(page).set('Authorization', auth());
    const pub = await publicHome();

    expect(admin.body.data.layout).toEqual(HOME.map((section) => ({ section, hidden: false })));
    expectToMatchContract(pub, 'get', '/api/v1/pages/{key}');
    expect(pub.body.data.layout).toEqual([...HOME]);
  });

  it('reorders the public layout once published, and not before', async () => {
    const reversed = [...HOME].reverse().map((section) => ({ section, hidden: false }));

    const saved = await saveLayout(reversed);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await publicHome()).body.data.layout).toEqual([...HOME]);

    await publish();
    expect((await publicHome()).body.data.layout).toEqual([...HOME].reverse());
  });

  it('leaves a hidden section out publicly, but keeps it and its content editable', async () => {
    const before = (await publicHome()).body.data.whyChooseUs;
    await saveLayout(HOME.map((section) => ({ section, hidden: section === 'whyChooseUs' })));
    await publish();

    const pub = await publicHome();
    const admin = await request(app).get(page).set('Authorization', auth());

    expectToMatchContract(pub, 'get', '/api/v1/pages/{key}');
    expect(pub.body.data.layout).not.toContain('whyChooseUs');
    expect(pub.body.data.whyChooseUs).toEqual(before);
    expect(admin.body.data.layout).toContainEqual({ section: 'whyChooseUs', hidden: true });
    expect(admin.body.data.whyChooseUs.title).toBe(before.title);
  });

  it('refuses a layout that leaves a section out', async () => {
    const res = await saveLayout(HOME.slice(1).map((section) => ({ section, hidden: false })));

    expect(res.status).toBe(400);
  });
});

describe('deleting a section', () => {
  it('hides it in the draft and keeps its content in Trash, from where it comes back', async () => {
    const res = await request(app)
      .delete(`${page}/sections/whyChooseUs`)
      .set('Authorization', auth());

    expectToMatchContract(res, 'delete', '/api/v1/admin/pages/{key}/sections/{section}');
    expect(res.body.data.layout).toContainEqual({ section: 'whyChooseUs', hidden: true });
    expect(res.body.data.draftState.hasDraft).toBe(true);
    const item = await Trash.findOne({ entity: 'pageSection' }).lean();
    expect(item?.originalId).toBe('home:whyChooseUs');

    await publish();
    expect((await publicHome()).body.data.layout).not.toContain('whyChooseUs');

    const restored = await request(app)
      .post(`/api/v1/admin/trash/${String(item?._id)}/restore`)
      .set('Authorization', auth())
      .send({ as: 'live' });

    expect(restored.body.data).toEqual({ entity: 'pageSection', originalId: 'home:whyChooseUs' });
    expect((await publicHome()).body.data.layout).toContain('whyChooseUs');
  });

  it('refuses to delete a shared section, which can only be hidden', async () => {
    const res = await request(app).delete(`${page}/sections/faqs`).set('Authorization', auth());

    expect(res.status).toBe(409);
  });

  it('is a 404 for a section the page does not have', async () => {
    const res = await request(app).delete(`${page}/sections/story`).set('Authorization', auth());

    expect(res.status).toBe(404);
  });
});
