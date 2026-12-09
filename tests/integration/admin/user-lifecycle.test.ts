import mongoose from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser, signIn } from '../../support/auth.js';
import { makeInsightDoc } from '../../support/factories.js';
import { AuditLog, Insight, RefreshToken } from '../../../src/models/index.js';
import { setMailer } from '../../../src/services/notify.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';

/**
 * A user after the invitation (ADR-080): change role with a note, reset their
 * password, deactivate and reactivate, and their activity. Access to these
 * routes is pinned in roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();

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

const as = async (): Promise<{ id: string; auth: string }> => {
  const { user, token } = await createTestUser({ roles: ['super_admin'] });
  return { id: user._id.toString(), auth: `Bearer ${token}` };
};

const missing = new mongoose.Types.ObjectId().toString();

describe('GET /api/v1/admin/users/{id}', () => {
  it('returns the user with their unpublished work counted', async () => {
    const { auth } = await as();
    const { user } = await createTestUser({ roles: ['author'] });
    await Insight.create(makeInsightDoc({ createdBy: user._id }));

    const res = await request(app)
      .get(`/api/v1/admin/users/${user._id.toString()}`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/users/{id}');
    expect(res.body.data.unpublishedItems).toBe(1);
  });

  it('returns 404 for an unknown user', async () => {
    const { auth } = await as();
    const res = await request(app).get(`/api/v1/admin/users/${missing}`).set('Authorization', auth);

    expect(res.status).toBe(404);
    expectToMatchContract(res, 'get', '/api/v1/admin/users/{id}');
  });
});

describe('POST /api/v1/admin/users/{id}/role', () => {
  it('changes the role and saves the note in the audit log', async () => {
    const { auth } = await as();
    const { user } = await createTestUser({ roles: ['comms_editor'] });

    const res = await request(app)
      .post(`/api/v1/admin/users/${user._id.toString()}/role`)
      .set('Authorization', auth)
      .send({ role: 'reviewer', note: 'Covering for the IT lead in December.' });

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/users/{id}/role');
    expect(res.body.data.roles).toEqual(['reviewer']);
    const entry = await AuditLog.findOne({ action: 'user.role.change' }).lean();
    expect(entry?.meta).toMatchObject({
      from: ['comms_editor'],
      to: ['reviewer'],
      note: 'Covering for the IT lead in December.',
    });
  });

  it('refuses an unknown role', async () => {
    const { auth } = await as();
    const { user } = await createTestUser({ roles: ['author'] });

    const res = await request(app)
      .post(`/api/v1/admin/users/${user._id.toString()}/role`)
      .set('Authorization', auth)
      .send({ role: 'no_such_role' });

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'post', '/api/v1/admin/users/{id}/role');
  });

  it('will not demote the last active super admin', async () => {
    const { id, auth } = await as();

    const res = await request(app)
      .post(`/api/v1/admin/users/${id}/role`)
      .set('Authorization', auth)
      .send({ role: 'author' });

    expect(res.status).toBe(409);
  });
});

describe('POST /api/v1/admin/users/{id}/password-reset', () => {
  it('emails a reset link, and refuses an account with no email', async () => {
    const { auth } = await as();
    const { user } = await createTestUser({ email: 'ada@spaajibade.test' });
    const { user: noEmail } = await createTestUser();

    const res = await request(app)
      .post(`/api/v1/admin/users/${user._id.toString()}/password-reset`)
      .set('Authorization', auth);
    const refused = await request(app)
      .post(`/api/v1/admin/users/${noEmail._id.toString()}/password-reset`)
      .set('Authorization', auth);

    expect(res.status).toBe(204);
    expectToMatchContract(res, 'post', '/api/v1/admin/users/{id}/password-reset');
    expect(sent[0]?.to).toBe('ada@spaajibade.test');
    expect(refused.status).toBe(409);
  });
});

describe('deactivating and reactivating', () => {
  it('signs them out, moves their drafts, keeps published work, and refuses their sign-in', async () => {
    const { id: adminId, auth } = await as();
    const { user } = await createTestUser({ username: 'leaver', roles: ['author'] });
    await signIn(app, { username: 'leaver' });
    const draft = await Insight.create(makeInsightDoc({ createdBy: user._id }));
    const live = await Insight.create(
      makeInsightDoc({
        title: 'Live',
        createdBy: user._id,
        status: 'published',
        publishedAt: new Date(),
      })
    );

    const res = await request(app)
      .post(`/api/v1/admin/users/${user._id.toString()}/deactivate`)
      .set('Authorization', auth)
      .send({ reassignTo: adminId });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/users/{id}/deactivate');
    expect(res.body.data).toMatchObject({ reassigned: 1, user: { status: 'deactivated' } });
    expect((await Insight.findById(draft._id).lean())?.createdBy?.toString()).toBe(adminId);
    expect((await Insight.findById(live._id).lean())?.createdBy?.toString()).toBe(
      user._id.toString()
    );
    expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);

    const login = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ username: 'leaver', password: 'a-correct-horse-battery-staple' });
    expect(login.status).toBe(403);

    const back = await request(app)
      .post(`/api/v1/admin/users/${user._id.toString()}/reactivate`)
      .set('Authorization', auth);
    expect(back.status).toBe(200);
    expectToMatchContract(back, 'post', '/api/v1/admin/users/{id}/reactivate');
    expect(back.body.data.status).toBe('active');
  });

  it('refuses to reassign to an unknown user', async () => {
    const { auth } = await as();
    const { user } = await createTestUser({ roles: ['author'] });

    const res = await request(app)
      .post(`/api/v1/admin/users/${user._id.toString()}/deactivate`)
      .set('Authorization', auth)
      .send({ reassignTo: missing });

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'post', '/api/v1/admin/users/{id}/deactivate');
  });

  it('will not deactivate yourself', async () => {
    const { id, auth } = await as();
    await createTestUser({ roles: ['super_admin'] });

    const res = await request(app)
      .post(`/api/v1/admin/users/${id}/deactivate`)
      .set('Authorization', auth)
      .send({});

    expect(res.status).toBe(409);
  });
});

describe('POST /api/v1/admin/users/{id}/invite', () => {
  it('sends a new link only while the invitation is pending', async () => {
    const { auth } = await as();
    const invited = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', auth)
      .send({ email: 'again@spaajibade.test', name: 'Again', roles: ['author'] });
    const { user: active } = await createTestUser();

    const resend = await request(app)
      .post(`/api/v1/admin/users/${invited.body.data.id as string}/invite`)
      .set('Authorization', auth);
    const refused = await request(app)
      .post(`/api/v1/admin/users/${active._id.toString()}/invite`)
      .set('Authorization', auth);

    expect(resend.status).toBe(204);
    expectToMatchContract(resend, 'post', '/api/v1/admin/users/{id}/invite');
    expect(sent).toHaveLength(2);
    expect(refused.status).toBe(409);
  });
});

describe('GET /api/v1/admin/users/{id}/activity', () => {
  it('lists what the user did, newest first', async () => {
    const { auth } = await as();
    const { user } = await createTestUser({ username: 'busy' });
    await signIn(app, { username: 'busy' });

    const res = await request(app)
      .get(`/api/v1/admin/users/${user._id.toString()}/activity`)
      .set('Authorization', auth);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/users/{id}/activity');
    expect(res.body.data[0].action).toBe('auth.login');
  });

  it('returns 404 for an unknown user', async () => {
    const { auth } = await as();
    const res = await request(app)
      .get(`/api/v1/admin/users/${missing}/activity`)
      .set('Authorization', auth);

    expect(res.status).toBe(404);
  });
});
