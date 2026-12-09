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
 * Invitation and reset links (ADR-080): single use, expiring, and never a way
 * to learn who has an account.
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

async function invite(email: string): Promise<string> {
  const { token } = await createTestUser({ roles: ['super_admin'] });
  await request(app)
    .post('/api/v1/admin/users')
    .set('Authorization', `Bearer ${token}`)
    .send({ email, name: 'New Associate', roles: ['author'] });
  return lastToken();
}

describe('accepting an invitation', () => {
  it('sets the first password once, then the user signs in and enrols', async () => {
    const token = await invite('invitee@spaajibade.test');

    const check = await post('links/check', { token });
    expect(check.status).toBe(200);
    expectToMatchContract(check, 'post', '/api/v1/admin/auth/links/check');
    expect(check.body.data).toMatchObject({ purpose: 'invite', email: 'invitee@spaajibade.test' });

    const accept = await post('invitations/accept', { token, password: 'my-first-long-password' });
    expect(accept.status).toBe(204);
    expectToMatchContract(accept, 'post', '/api/v1/admin/auth/invitations/accept');

    const again = await post('invitations/accept', { token, password: 'my-second-long-password' });
    expect(again.status).toBe(400);
    expectToMatchContract(again, 'post', '/api/v1/admin/auth/invitations/accept');

    const login = await post('login', {
      email: 'invitee@spaajibade.test',
      password: 'my-first-long-password',
    });
    expect(login.body.data.step).toBe('two_factor_setup');
    expect((await User.findOne({ email: 'invitee@spaajibade.test' }).lean())?.invitePending).toBe(
      false
    );
  });

  it('refuses an expired invitation', async () => {
    const token = await invite('late@spaajibade.test');
    await AccountToken.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });

    const res = await post('invitations/accept', { token, password: 'my-first-long-password' });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('token');
  });

  it('cannot sign in before the invitation is accepted', async () => {
    await invite('pending@spaajibade.test');

    const res = await post('login', {
      email: 'pending@spaajibade.test',
      password: 'any-guess-at-all',
    });

    expect(res.status).toBe(401);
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

    await post('password/forgot', { email: 'forgetful@spaajibade.test' });
    const token = lastToken();
    const res = await post('password/reset', { token, password: 'a-fresh-long-password' });
    const reused = await post('password/reset', { token, password: 'another-fresh-password' });

    const written = logs.release();
    expect(res.status).toBe(204);
    expectToMatchContract(res, 'post', '/api/v1/admin/auth/password/reset');
    expect(reused.status).toBe(400);
    expect(written).not.toContain(token);
    expect(await RefreshToken.countDocuments({ user: user._id, revokedAt: null })).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'auth.password_reset' })).toBe(1);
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
