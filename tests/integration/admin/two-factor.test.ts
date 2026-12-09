import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import {
  createTestUser,
  nextCode,
  signAccessToken,
  signIn,
  TEST_PASSWORD,
  TEST_TOTP_SECRET,
} from '../../support/auth.js';
import { AccountToken, AuditLog, User } from '../../../src/models/index.js';
import { AUTH } from '../../../src/config/constants.js';
import { totpCode, totpStep } from '../../../src/helpers/totp.helper.js';

/**
 * Two-step verification (ADR-080). What is pinned here is what a passing
 * happy path cannot show: that every code and challenge works once, that a
 * password alone opens nothing, and that a trusted device is really trusted.
 */

setupTestDb();

const app = buildTestApp();

const passwordStep = (username: string, extra: Record<string, unknown> = {}): request.Test =>
  request(app)
    .post('/api/v1/admin/auth/login')
    .send({ username, password: TEST_PASSWORD, ...extra });

const verify = (body: Record<string, unknown>): request.Test =>
  request(app).post('/api/v1/admin/auth/login/verify').send(body);

const cookie = (res: request.Response, name: string): string => {
  const header: unknown = res.headers['set-cookie'];
  const all = Array.isArray(header) ? header.map(String) : [];
  return all.find((value) => value.startsWith(`${name}=`)) ?? '';
};

describe('first sign-in sets up two-step verification', () => {
  it('enrols with a code from the new secret and returns ten backup codes', async () => {
    await createTestUser({ username: 'fresh', twoFactor: false });

    const first = await passwordStep('fresh');
    expect(first.body.data.step).toBe('two_factor_setup');
    expectToMatchContract(first, 'post', '/api/v1/admin/auth/login');

    const secret: string = first.body.data.setup.secret;
    const res = await verify({
      challengeToken: first.body.data.challengeToken,
      code: totpCode(secret, totpStep(Date.now())),
    });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/auth/login/verify');
    expect(res.body.data.backupCodes).toHaveLength(10);
    expect(res.body.data.user.twoFactorEnabled).toBe(true);

    const stored = await User.findOne({ username: 'fresh' })
      .select('+backupCodes +totpSecret')
      .lean();
    // Stored hashed and encrypted, never as issued.
    expect(JSON.stringify(stored)).not.toContain(res.body.data.backupCodes[0]);
    expect(stored?.totpSecret).not.toContain(secret);
    expect(await AuditLog.countDocuments({ action: 'auth.two_factor.enable' })).toBe(1);
  });

  it('refuses an access token for an account that never enrolled', async () => {
    const { user } = await createTestUser({ twoFactor: false });
    const token = signAccessToken({ sub: user._id.toString() });

    const res = await request(app)
      .get('/api/v1/admin/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
  });
});

describe('POST /api/v1/admin/auth/login/verify', () => {
  it('returns 400 without a code or backup code', async () => {
    const res = await verify({ challengeToken: 'x' });

    expect(res.status).toBe(400);
    expectToMatchContract(res, 'post', '/api/v1/admin/auth/login/verify');
  });

  it('refuses a wrong code, and burns the challenge after five', async () => {
    const { user } = await createTestUser({ username: 'guesser' });
    const { body } = await passwordStep('guesser');

    for (let attempt = 0; attempt < AUTH.maxChallengeAttempts; attempt += 1) {
      const wrong = await verify({ challengeToken: body.data.challengeToken, code: '000000' });
      expect(wrong.status).toBe(401);
    }

    const right = await verify({
      challengeToken: body.data.challengeToken,
      code: await nextCode(user._id),
    });
    expect(right.status).toBe(401);
  });

  it('accepts a challenge once', async () => {
    const { user } = await createTestUser({ username: 'twice' });
    const { body } = await passwordStep('twice');

    const first = await verify({
      challengeToken: body.data.challengeToken,
      code: await nextCode(user._id),
    });
    const second = await verify({
      challengeToken: body.data.challengeToken,
      code: await nextCode(user._id),
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(401);
  });

  it('refuses an expired challenge', async () => {
    const { user } = await createTestUser({ username: 'slow' });
    const { body } = await passwordStep('slow');
    await AccountToken.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });

    const res = await verify({
      challengeToken: body.data.challengeToken,
      code: await nextCode(user._id),
    });

    expect(res.status).toBe(401);
  });

  it('refuses a code that has already been used, even inside its window', async () => {
    await createTestUser({ username: 'replay' });
    const code = totpCode(TEST_TOTP_SECRET, totpStep(Date.now()));

    const first = await passwordStep('replay');
    const ok = await verify({ challengeToken: first.body.data.challengeToken, code });
    const second = await passwordStep('replay');
    const replayed = await verify({ challengeToken: second.body.data.challengeToken, code });

    expect(ok.status).toBe(200);
    expect(replayed.status).toBe(401);
  });

  it('accepts a backup code once', async () => {
    const { user } = await createTestUser({ username: 'lostphone' });
    const regenerate = await request(app)
      .post('/api/v1/admin/auth/two-factor/backup-codes')
      .set('Authorization', `Bearer ${signAccessToken({ sub: user._id.toString() })}`)
      .send({ password: TEST_PASSWORD });
    const backupCode: string = regenerate.body.data.backupCodes[0];

    const one = await passwordStep('lostphone');
    const used = await verify({ challengeToken: one.body.data.challengeToken, backupCode });
    const two = await passwordStep('lostphone');
    const reused = await verify({ challengeToken: two.body.data.challengeToken, backupCode });

    expect(used.status).toBe(200);
    expect(reused.status).toBe(401);
  });
});

describe('trusted devices and keeping signed in', () => {
  it('skips the code on a trusted device until the password changes', async () => {
    await createTestUser({ username: 'laptop' });
    const trusted = await signIn(app, { username: 'laptop', trustDevice: true });
    const device = cookie(trusted, AUTH.deviceCookieName);
    expect(device).toContain('HttpOnly');

    const again = await passwordStep('laptop').set('Cookie', device.split(';')[0] ?? '');
    expect(again.body.data.accessToken).toBeTruthy();
    expectToMatchContract(again, 'post', '/api/v1/admin/auth/login');

    // Whole-second `iat`, so the change must land in a later second.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await request(app)
      .post('/api/v1/admin/auth/password')
      .set('Authorization', `Bearer ${again.body.data.accessToken as string}`)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'another-long-passphrase' });

    const after = await request(app)
      .post('/api/v1/admin/auth/login')
      .set('Cookie', device.split(';')[0] ?? '')
      .send({ username: 'laptop', password: 'another-long-passphrase' });
    expect(after.body.data.step).toBe('two_factor');
  });

  it('makes the refresh cookie last 30 days only when asked', async () => {
    await createTestUser({ username: 'keeper' });
    await createTestUser({ username: 'visitor' });

    const kept = cookie(
      await signIn(app, { username: 'keeper', keepSignedIn: true }),
      AUTH.refreshCookieName
    );
    const session = cookie(await signIn(app, { username: 'visitor' }), AUTH.refreshCookieName);

    expect(kept).toContain('Expires=');
    expect(session).not.toContain('Expires=');
  });
});

describe('two-step verification on My account', () => {
  it('moves to a new authenticator with the password and a code', async () => {
    const { user, token } = await createTestUser({ username: 'mover' });
    const auth = `Bearer ${token}`;

    const setup = await request(app)
      .post('/api/v1/admin/auth/two-factor/setup')
      .set('Authorization', auth)
      .send({ password: TEST_PASSWORD });
    expect(setup.status).toBe(200);
    expectToMatchContract(setup, 'post', '/api/v1/admin/auth/two-factor/setup');

    const enable = await request(app)
      .post('/api/v1/admin/auth/two-factor/enable')
      .set('Authorization', auth)
      .send({ code: totpCode(setup.body.data.secret as string, totpStep(Date.now())) });
    expect(enable.status, JSON.stringify(enable.body)).toBe(200);
    expectToMatchContract(enable, 'post', '/api/v1/admin/auth/two-factor/enable');
    expect(enable.body.data.backupCodes).toHaveLength(10);

    // The old secret no longer signs in.
    const first = await passwordStep('mover');
    const old = await verify({
      challengeToken: first.body.data.challengeToken,
      code: await nextCode(user._id),
    });
    expect(old.status).toBe(401);
  });

  it('refuses to enable with nothing pending, and a malformed code', async () => {
    const { token } = await createTestUser();
    const enable = (code: string): request.Test =>
      request(app)
        .post('/api/v1/admin/auth/two-factor/enable')
        .set('Authorization', `Bearer ${token}`)
        .send({ code });

    expect((await enable('123456')).status).toBe(409);
    const bad = await enable('12ab');
    expect(bad.status).toBe(400);
    expectToMatchContract(bad, 'post', '/api/v1/admin/auth/two-factor/enable');
  });

  it('replaces the backup codes only with the right password', async () => {
    const { token } = await createTestUser();
    const send = (password: string): request.Test =>
      request(app)
        .post('/api/v1/admin/auth/two-factor/backup-codes')
        .set('Authorization', `Bearer ${token}`)
        .send({ password });

    const wrong = await send('not-my-password');
    const right = await send(TEST_PASSWORD);

    expect(wrong.status).toBe(401);
    expect(right.status).toBe(200);
    expectToMatchContract(right, 'post', '/api/v1/admin/auth/two-factor/backup-codes');
  });
});
