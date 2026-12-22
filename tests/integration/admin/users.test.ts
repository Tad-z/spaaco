import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { AuditLog, Person, RefreshToken, User } from '../../../src/models/index.js';
import { setMailer } from '../../../src/services/notify.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';
import { makePersonDoc } from '../../support/factories.js';
import { record } from '../../../src/services/audit.service.js';

/**
 * Admin accounts and the audit log. Role enforcement lives in roles.test.ts,
 * so this file is about behaviour rather than access.
 */

setupTestDb();

const app = buildTestApp();

const asAdmin = async (): Promise<string> => (await createTestUser({ role: 'super_admin' })).token;

const sent: SentMail[] = [];

beforeEach(() => {
  sent.length = 0;
  setMailer({
    name: 'spy',
    send: (mail: SentMail): Promise<void> => {
      sent.push(mail);
      return Promise.resolve();
    },
  });
});

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

describe('GET /api/v1/admin/users', () => {
  it('lists users with pagination meta and matches the contract', async () => {
    const token = await asAdmin();

    const res = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/users');
    expect(res.body.meta.total).toBe(1);
  });

  it('never exposes password hashes or TOTP secrets', async () => {
    const token = await asAdmin();

    const res = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${token}`);

    const body = JSON.stringify(res.body);
    expect(body).not.toContain('passwordHash');
    expect(body).not.toContain('argon2');
    expect(body).not.toContain('secretEncrypted');
  });

  it('returns 400 for a pageSize beyond the documented maximum', async () => {
    const token = await asAdmin();

    const res = await request(app)
      .get('/api/v1/admin/users?pageSize=500')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'get', '/api/v1/admin/users');
  });
});

describe('POST /api/v1/admin/users (ADR-161)', () => {
  it('creates an active account with a one-time password and sends no email', async () => {
    const token = await asAdmin();

    const res = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'New Associate',
        username: 'new.associate',
        role: 'hr',
        temporaryPassword: 'a-one-time-password',
      });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/admin/users');
    expect(res.body.data).toMatchObject({
      username: 'new.associate',
      email: null,
      status: 'active',
      mustChangePassword: true,
    });
    expect(sent).toHaveLength(0);
    const entry = await AuditLog.findOne({ action: 'user.create' }).lean();
    expect(JSON.stringify(entry)).not.toContain('a-one-time-password');
  });

  it('rejects a username already on an account with 409', async () => {
    const token = await asAdmin();
    await createTestUser({ username: 'taken' });

    const res = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Someone Else',
        username: 'taken',
        role: 'hr',
        temporaryPassword: 'x'.repeat(12),
      });

    expect(res.status).toBe(409);
    expectToMatchContract(res, 'post', '/api/v1/admin/users');
  });

  it('rejects a one-time password shorter than 12 characters', async () => {
    const res = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${await asAdmin()}`)
      .send({ name: 'Ada', username: 'ada', role: 'hr', temporaryPassword: 'short' });

    expect(res.status).toBe(400);
  });
});

describe('POST /api/v1/admin/users/{id}/temporary-password', () => {
  it('replaces the password, signs them out and holds the account until they choose', async () => {
    const { user } = await createTestUser({ role: 'hr', username: 'forgot' });
    await RefreshToken.create({
      user: user._id,
      tokenHash: 'h'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
    });

    const res = await request(app)
      .post(`/api/v1/admin/users/${user._id.toString()}/temporary-password`)
      .set('Authorization', `Bearer ${await asAdmin()}`)
      .send({ temporaryPassword: 'a-new-one-time-password' });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/users/{id}/temporary-password');
    expect(res.body.data.mustChangePassword).toBe(true);
    expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);
    const entry = await AuditLog.findOne({ action: 'user.temporary_password' }).lean();
    expect(entry?.changes).toEqual([{ field: 'password', before: null, after: null }]);
  });

  it('answers 404 for an unknown user', async () => {
    const res = await request(app)
      .post('/api/v1/admin/users/665f1a2b3c4d5e6f70819293/temporary-password')
      .set('Authorization', `Bearer ${await asAdmin()}`)
      .send({ temporaryPassword: 'a-new-one-time-password' });

    expect(res.status).toBe(404);
    expectToMatchContract(res, 'post', '/api/v1/admin/users/{id}/temporary-password');
  });
});

describe('PATCH /api/v1/admin/users/{id}', () => {
  it('links an account to a People profile, once (ADR-079)', async () => {
    const token = await asAdmin();
    const person = await Person.create(makePersonDoc());
    const first = await createTestUser({ role: 'hr' });
    const second = await createTestUser({ role: 'hr' });

    const link = (id: string): request.Test =>
      request(app)
        .patch(`/api/v1/admin/users/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ person: person._id.toString() });

    const linked = await link(first.user._id.toString());
    const again = await link(second.user._id.toString());

    expect(linked.status, JSON.stringify(linked.body)).toBe(200);
    expect(linked.body.data.person).toBe(person._id.toString());
    expect(linked.body.data.permissions).toContain('edit_own_profile');
    expect(again.status).toBe(409);
  });

  it('returns 404 for an unknown user', async () => {
    const res = await request(app)
      .patch(`/api/v1/admin/users/${new mongoose.Types.ObjectId().toString()}`)
      .set('Authorization', `Bearer ${await asAdmin()}`)
      .send({ name: 'Nobody' });

    expect(res.status).toBe(404);
    expectToMatchContract(res, 'patch', '/api/v1/admin/users/{id}');
  });

  it('refuses roles here, which change only with a note', async () => {
    const { user } = await createTestUser({ role: 'hr' });

    const res = await request(app)
      .patch(`/api/v1/admin/users/${user._id.toString()}`)
      .set('Authorization', `Bearer ${await asAdmin()}`)
      .send({ role: 'super_admin' });

    expect(res.status).toBe(400);
  });
});

describe('GET /api/v1/admin/audit-logs', () => {
  it('lists entries newest first with the actor expanded', async () => {
    const { user, token } = await createTestUser({ role: 'super_admin' });

    await record({
      actor: user._id,
      action: 'insight.publish',
      entity: 'Insight',
      meta: { slug: 'x' },
    });

    const res = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/audit-logs');
    expect(res.body.data[0].action).toBe('insight.publish');
    // Identified by username: the stable account identity, unlike an email
    // the holder can change or clear.
    expect(res.body.data[0].actor.username).toBe(user.username);
  });

  it('filters by action', async () => {
    const { user, token } = await createTestUser({ role: 'super_admin' });

    await record({ actor: user._id, action: 'insight.publish', entity: 'Insight' });
    await record({ actor: user._id, action: 'application.cv.view', entity: 'Application' });

    const res = await request(app)
      .get('/api/v1/admin/audit-logs?action=application.cv.view')
      .set('Authorization', `Bearer ${token}`);

    expect(res.body.meta.total).toBe(1);
    expect(res.body.data[0].action).toBe('application.cv.view');
  });

  it('survives a deleted actor rather than failing the whole page', async () => {
    const { user, token } = await createTestUser({ role: 'super_admin' });
    const { user: other } = await createTestUser({ username: 'ghost' });

    await record({ actor: other._id, action: 'insight.publish', entity: 'Insight' });
    await User.deleteOne({ _id: other._id });

    const res = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data[0].actor).toBeNull();
    expect(user.username).toBeTruthy();
  });

  it('does not let a failed audit write break the action being audited', async () => {
    // A recording failure must be swallowed: refusing to publish because the
    // audit collection hiccuped would be worse than a missing line.
    await expect(record({ action: 'x'.repeat(200), entity: 'Insight' })).resolves.toBeUndefined();

    expect(await AuditLog.countDocuments({ action: 'x'.repeat(200) })).toBe(0);
  });
});
