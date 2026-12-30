import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import mongoose from 'mongoose';
import { runSeed } from '../../../scripts/seed.js';
import { makeInsightDoc } from '../../support/factories.js';
import { Insight } from '../../../src/models/index.js';
import { record } from '../../../src/services/audit.service.js';

/**
 * The activity log (ADR-149) and per-person permissions (ADR-148). Access is
 * in roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();

let auth = '';

beforeEach(async () => {
  await runSeed();
  auth = `Bearer ${(await createTestUser({ role: 'super_admin' })).token}`;
});

const activity = (query: Record<string, string> = {}): request.Test =>
  request(app).get('/api/v1/admin/activity').query(query).set('Authorization', auth);

describe('PATCH /api/v1/admin/users/{id} with permissions (ADR-148)', () => {
  it('replaces the role permissions, and logs the old and new lists', async () => {
    const { user, token } = await createTestUser({ role: 'business_dev' });

    const res = await request(app)
      .patch(`/api/v1/admin/users/${user._id.toString()}`)
      .set('Authorization', auth)
      .send({ permissions: ['careers', 'media_library'] });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'patch', '/api/v1/admin/users/{id}');
    expect(res.body.data).toMatchObject({
      permissions: ['careers', 'media_library'],
      permissionsCustomised: true,
    });

    // The guards use the pick at once.
    const me = await request(app)
      .get('/api/v1/admin/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(me.body.data.permissions).toEqual(['careers', 'media_library']);

    const log = await activity({ entity: 'User' });
    expect(log.status, JSON.stringify(log.body)).toBe(200);
    expectToMatchContract(log, 'get', '/api/v1/admin/activity');
    expect(log.body.data[0]).toMatchObject({
      action: 'user.permissions.change',
      summary: "Changed a user's permissions",
      changes: [{ field: 'permissions', before: null, after: ['careers', 'media_library'] }],
    });

    const back = await request(app)
      .patch(`/api/v1/admin/users/${user._id.toString()}`)
      .set('Authorization', auth)
      .send({ permissions: null });
    expect(back.body.data.permissionsCustomised).toBe(false);
    expect(back.body.data.permissions).toContain('bookings_messages');
  });
});

describe('GET /api/v1/admin/activity', () => {
  it('keeps old and new settings values, and the changed sections and version of a page', async () => {
    const settings = await request(app).get('/api/v1/admin/settings').set('Authorization', auth);
    await request(app)
      .patch('/api/v1/admin/settings')
      .set('Authorization', auth)
      .set('If-Match', String(settings.body.data.revision))
      .send({ tagline: 'A new tagline' })
      .expect(200);

    const page = await request(app).get('/api/v1/admin/pages/careers').set('Authorization', auth);
    await request(app)
      .patch('/api/v1/admin/pages/careers')
      .set('Authorization', auth)
      .set('If-Match', String(page.body.data.revision))
      .send({ hero: { ...page.body.data.hero, title: 'Work with us' } })
      .expect(200);
    await request(app)
      .post('/api/v1/admin/pages/careers/publish')
      .set('Authorization', auth)
      .send({})
      .expect(200);

    const res = await activity();

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/activity');
    const [published, saved, settingsSave] = res.body.data;
    expect(published).toMatchObject({
      action: 'page.publish',
      key: 'careers',
      title: 'Careers',
      summary: expect.stringContaining('"Careers"'),
      changedFields: ['hero'],
      changes: null,
      version: 1,
    });
    expect(saved).toMatchObject({ action: 'page.save', changedFields: ['hero'], version: null });
    expect(settingsSave).toMatchObject({
      action: 'settings.save',
      key: null,
      summary: 'Saved changes to site settings',
      changes: [{ field: 'tagline', before: settings.body.data.tagline, after: 'A new tagline' }],
    });
  });

  it('names a record by its title today, and by its slug once it is gone (ADR-165)', async () => {
    const post = await Insight.create(makeInsightDoc({ title: 'Regulatory Update', slug: 'reg' }));
    await record({
      action: 'insights.publish',
      entity: 'Insight',
      entityId: post._id,
      meta: { slug: 'reg' },
    });
    await record({
      action: 'insights.delete',
      entity: 'Insight',
      entityId: new mongoose.Types.ObjectId(),
      meta: { slug: 'gone' },
    });

    const res = await activity({ entity: 'Insight' });

    expectToMatchContract(res, 'get', '/api/v1/admin/activity');
    expect(res.body.data.map((e: { title: string | null; summary: string }) => e)).toEqual([
      expect.objectContaining({ title: null, summary: expect.stringContaining('"gone"') }),
      expect.objectContaining({
        title: 'Regulatory Update',
        summary: expect.stringContaining('"Regulatory Update"'),
      }),
    ]);
  });

  it('filters by time', async () => {
    const res = await activity({ from: new Date(Date.now() + 60_000).toISOString() });

    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(0);
  });

  it('refuses a bad date', async () => {
    const res = await activity({ from: 'not-a-date' });

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'get', '/api/v1/admin/activity');
  });
});
