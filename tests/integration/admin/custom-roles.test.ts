import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { AuditLog } from '../../../src/models/index.js';

/**
 * Custom roles (ADR-079). Access to these routes is pinned in roles.test.ts;
 * this file is about what they do.
 */

setupTestDb();

const app = buildTestApp();

const asAdmin = async (): Promise<string> =>
  (await createTestUser({ roles: ['super_admin'] })).token;

const create = (token: string, body: Record<string, unknown>): request.Test =>
  request(app).post('/api/v1/admin/roles').set('Authorization', `Bearer ${token}`).send(body);

describe('GET /api/v1/admin/roles', () => {
  it('lists the six built-in roles first, with counts', async () => {
    const token = await asAdmin();
    await create(token, { name: 'Events coordinator', permissions: ['edit_pages'] });

    const res = await request(app)
      .get('/api/v1/admin/roles')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/roles');
    expect(res.body.data.map((role: { key: string }) => role.key)).toEqual([
      'super_admin',
      'comms_editor',
      'reviewer',
      'author',
      'intake',
      'hr',
      'events_coordinator',
    ]);
    expect(res.body.data[0].userCount).toBe(1);
  });
});

describe('POST /api/v1/admin/roles', () => {
  it('creates a role whose key comes from its name, and audits it', async () => {
    const token = await asAdmin();

    const res = await create(token, { name: 'Events coordinator', permissions: ['edit_pages'] });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/admin/roles');
    expect(res.body.data.key).toBe('events_coordinator');
    expect(await AuditLog.countDocuments({ action: 'role.create' })).toBe(1);
  });

  it('refuses an unknown permission', async () => {
    const res = await create(await asAdmin(), { name: 'Odd', permissions: ['launch_rockets'] });

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'post', '/api/v1/admin/roles');
  });

  it('refuses a name that would shadow a built-in role', async () => {
    const res = await create(await asAdmin(), { name: 'Super admin', permissions: [] });

    expect(res.status).toBe(409);
  });
});

describe('PATCH /api/v1/admin/roles/{key}', () => {
  it('changes permissions, and the holder gains them on the next request', async () => {
    const token = await asAdmin();
    await create(token, { name: 'Helper', permissions: [] });
    const holder = await createTestUser({ roles: ['helper'] });

    const before = await request(app)
      .get('/api/v1/admin/media')
      .set('Authorization', `Bearer ${holder.token}`);
    const res = await request(app)
      .patch('/api/v1/admin/roles/helper')
      .set('Authorization', `Bearer ${token}`)
      .send({ permissions: ['media_library'] });
    const after = await request(app)
      .get('/api/v1/admin/media')
      .set('Authorization', `Bearer ${holder.token}`);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'patch', '/api/v1/admin/roles/{key}');
    expect(before.status).toBe(403);
    expect(after.status).toBe(200);
  });

  it('refuses to change a built-in role', async () => {
    const res = await request(app)
      .patch('/api/v1/admin/roles/author')
      .set('Authorization', `Bearer ${await asAdmin()}`)
      .send({ permissions: ['users_roles_settings'] });

    expect(res.status).toBe(409);
    expectToMatchContract(res, 'patch', '/api/v1/admin/roles/{key}');
  });

  it('returns 404 for an unknown role', async () => {
    const res = await request(app)
      .patch('/api/v1/admin/roles/nobody_here')
      .set('Authorization', `Bearer ${await asAdmin()}`)
      .send({ name: 'Nobody' });

    expect(res.status).toBe(404);
    expectToMatchContract(res, 'patch', '/api/v1/admin/roles/{key}');
  });
});

describe('DELETE /api/v1/admin/roles/{key}', () => {
  it('deletes an unused role and refuses one still held', async () => {
    const token = await asAdmin();
    await create(token, { name: 'Unused', permissions: [] });
    await create(token, { name: 'Held', permissions: [] });
    await createTestUser({ roles: ['held'] });

    const del = (key: string): request.Test =>
      request(app).delete(`/api/v1/admin/roles/${key}`).set('Authorization', `Bearer ${token}`);

    const unused = await del('unused');
    const held = await del('held');

    expect(unused.status).toBe(204);
    expectToMatchContract(unused, 'delete', '/api/v1/admin/roles/{key}');
    expect(held.status).toBe(409);
    expect((await del('unused')).status).toBe(404);
  });
});
