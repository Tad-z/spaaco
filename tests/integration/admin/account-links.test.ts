import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser, signIn, TEST_PASSWORD } from '../../support/auth.js';
import { captureLogs } from '../../support/logs.js';
import { AccountToken, AuditLog, RefreshToken, User } from '../../../src/models/index.js';
import { setMailer } from '../../../src/services/notify.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';

/**
 * One-time passwords (ADR-161) and reset links (ADR-080): single use,
 * expiring, and never a way to learn who has an account.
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

/** The token in the last email's link. */
const lastToken = (): string => {
  const match = /token=([A-Za-z0-9_%-]+)/.exec(sent.at(-1)?.text ?? '');
  return decodeURIComponent(match?.[1] ?? '');
};

const post = (path: string, body: Record<string, unknown>): request.Test =>
  request(app).post(`/api/v1/admin/auth/${path}`).send(body);

describe('a one-time password (ADR-161)', () => {
  it('opens nothing but "choose your own" until it is replaced', async () => {
    const { user, token } = await createTestUser({ role: 'super_admin', username: 'newcomer' });
    await User.updateOne({ _id: user._id }, { mustChangePassword: true });
    const auth = `Bearer ${token}`;

    const me = await request(app).get('/api/v1/admin/auth/me').set('Authorization', auth);
    expect(me.status).toBe(200);
    expect(me.body.data.mustChangePassword).toBe(true);

    const blocked = await request(app).get('/api/v1/admin/users').set('Authorization', auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const changed = await request(app)
      .post('/api/v1/admin/auth/password')
      .set('Authorization', auth)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'my-own-long-password' });
    expect(changed.status, JSON.stringify(changed.body)).toBe(204);
    expect((await User.findById(user._id).lean())?.mustChangePassword).toBe(false);

    const again = await signIn(app, { username: 'newcomer', password: 'my-own-long-password' });
    const users = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${String(again.body.data.accessToken)}`);
    expect(users.status).toBe(200);
  });
});

describe('forgot and reset password', () => {
  it('answers 202 whether or not the account exists, and emails only a real one', async () => {
    await createTestUser({ email: 'real@spaajibade.test' });

    const real = await post('password/forgot', { email: 'real@spaajibade.test' });
    const unknown = await post('password/forgot', { email: 'nobody@spaajibade.test' });

    expect(real.status).toBe(202);
    expectToMatchContract(real, 'post', '/api/v1/admin/auth/password/forgot');
    expect(unknown.status).toBe(202);
    expect(sent).toHaveLength(1);
  });

  it('resets once, signs out everywhere, and keeps the token out of the log', async () => {
    const { user } = await createTestUser({
      username: 'forgetful',
      email: 'forgetful@spaajibade.test',
    });
    await signIn(app, { username: 'forgetful' });
    const logs = captureLogs();

    await User.updateOne({ _id: user._id }, { mustChangePassword: true });

    await post('password/forgot', { email: 'forgetful@spaajibade.test' });
    const token = lastToken();
    const check = await post('links/check', { token });
    expect(check.status).toBe(200);
    expectToMatchContract(check, 'post', '/api/v1/admin/auth/links/check');
    expect(check.body.data.purpose).toBe('password_reset');
    const res = await post('password/reset', { token, password: 'a-fresh-long-password' });
    const reused = await post('password/reset', { token, password: 'another-fresh-password' });

    const written = logs.release();
    expect(res.status).toBe(204);
    expectToMatchContract(res, 'post', '/api/v1/admin/auth/password/reset');
    expect(reused.status).toBe(400);
    expect(written).not.toContain(token);
    expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'auth.password_reset' })).toBe(1);
    // A reset ends a one-time password's hold too (ADR-161).
    expect((await User.findById(user._id).lean())?.mustChangePassword).toBe(false);
  });

  it('refuses a password used recently', async () => {
    await createTestUser({ email: 'same@spaajibade.test' });
    await post('password/forgot', { email: 'same@spaajibade.test' });

    const res = await post('password/reset', { token: lastToken(), password: TEST_PASSWORD });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('password');
  });

  it('refuses a reset link after thirty minutes', async () => {
    await createTestUser({ email: 'old@spaajibade.test' });
    await post('password/forgot', { email: 'old@spaajibade.test' });
    await AccountToken.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });

    const res = await post('password/reset', {
      token: lastToken(),
      password: 'a-fresh-long-password',
    });

    expect(res.status).toBe(400);
  });
});
