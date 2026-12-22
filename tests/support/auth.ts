import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import request from 'supertest';
import type { Express } from 'express';
import { TEST_ACCESS_SECRET, TEST_ENV } from './test-env.js';
import { User } from '../../src/models/index.js';
import { hashPassword } from '../../src/services/password.service.js';
import { encryptSecret } from '../../src/helpers/crypto.helper.js';
import { totpCode, totpStep } from '../../src/helpers/totp.helper.js';
import type { IUser } from '../../src/interfaces/user.interface.js';

/**
 * Signs access tokens for tests.
 *
 * Real tokens signed with the real secret, not a stubbed verifier: the point
 * of a preview test is that verification actually happens, so a test that
 * bypassed it would prove nothing.
 */
export interface TokenClaims {
  readonly sub?: string;
  readonly role?: string;
  /** Taken from jsonwebtoken, which types its duration strings precisely. */
  readonly expiresIn?: jwt.SignOptions['expiresIn'];
}

export function signAccessToken(claims: TokenClaims = {}): string {
  return jwt.sign(
    { sub: claims.sub ?? new Types.ObjectId().toString(), role: claims.role ?? 'super_admin' },
    TEST_ACCESS_SECRET,
    { expiresIn: claims.expiresIn ?? '5m' }
  );
}

/** A token signed with the wrong key: structurally valid, cryptographically not. */
export function signWithWrongSecret(): string {
  return jwt.sign(
    { sub: new Types.ObjectId().toString(), role: 'super_admin' },
    'a-different-secret-entirely',
    {
      expiresIn: '5m',
    }
  );
}

export const expiredToken = (): string =>
  jwt.sign({ sub: new Types.ObjectId().toString(), role: 'super_admin' }, TEST_ACCESS_SECRET, {
    expiresIn: '-1s',
  });

/**
 * Creates a real admin user and returns a real token for it.
 *
 * Two-step verification is enrolled by default, with `TEST_TOTP_SECRET`,
 * because `requireAuth` refuses any account without it (ADR-080). The
 * production rule is not weakened: the helper simply creates the state a real
 * enrolment would leave, and `signIn` below answers the real second step.
 */
export interface TestUserOptions {
  readonly role?: string;
  readonly isActive?: boolean;
  /** The login identifier. Defaults to a unique one, so tests do not collide. */
  readonly username?: string;
  /** The notification address, which is optional on a real account too. */
  readonly email?: string | null;
  readonly password?: string;
  /** The People profile the account is linked to (ADR-079). */
  readonly person?: Types.ObjectId | null;
  /** False for an account that has not set up two-step verification yet. */
  readonly twoFactor?: boolean;
  /** The IT manager's pick instead of the role's (ADR-148). */
  readonly permissions?: string[];
}

export const TEST_PASSWORD = 'a-correct-horse-battery-staple';

/** The authenticator secret every enrolled test user shares (base32). */
export const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

const ENCRYPTION_KEY = TEST_ENV.ENCRYPTION_KEY ?? '';

export async function createTestUser(
  options: TestUserOptions = {}
): Promise<{ user: IUser; token: string }> {
  const created = await User.create({
    username: options.username ?? `user-${new Types.ObjectId().toString()}`,
    name: 'Test User',
    email: options.email ?? null,
    passwordHash: await hashPassword(options.password ?? TEST_PASSWORD),
    role: options.role ?? 'super_admin',
    isActive: options.isActive ?? true,
    person: options.person ?? null,
    ...(options.permissions ? { permissions: options.permissions } : {}),
    twoFactorEnabled: options.twoFactor ?? true,
    totpSecret:
      options.twoFactor === false ? null : encryptSecret(TEST_TOTP_SECRET, ENCRYPTION_KEY),
  });

  const user = created.toObject<IUser>();
  return { user, token: signAccessToken({ sub: user._id.toString(), role: user.role }) };
}

/**
 * A token that actually grants preview.
 *
 * `signAccessToken()` alone no longer does: preview reloads the user and
 * requires an active, content-capable account, so a signature-valid token
 * with nothing behind it is treated as anonymous. Tests about preview want a
 * real editor; tests about *refusing* preview still use the bare signer.
 */
export async function previewToken(): Promise<string> {
  const { token } = await createTestUser({ role: 'business_dev' });
  return token;
}

/**
 * A code the server will accept for this user now: one step either side of
 * the clock is valid, and a step at or before the last one used is refused as
 * a replay, so this picks the earliest unused step in the window. That allows
 * three sign-ins per user per 30 seconds, which is plenty for a test.
 */
export async function nextCode(userId: Types.ObjectId, secret = TEST_TOTP_SECRET): Promise<string> {
  const stored = await User.findById(userId).select('+totpLastStep').lean();
  const last = stored?.totpLastStep ?? 0;
  const now = totpStep(Date.now());

  for (const step of [now - 1, now, now + 1]) {
    if (step > last) return totpCode(secret, step);
  }
  throw new Error('no unused TOTP step left in the window; wait 30 seconds');
}

export interface SignInOptions {
  readonly username?: string;
  readonly email?: string;
  readonly password?: string;
  readonly keepSignedIn?: boolean;
}

/** Both steps of a real sign-in, returning the final response (with cookies). */
export async function signIn(app: Express, options: SignInOptions): Promise<request.Response> {
  const first = await request(app)
    .post('/api/v1/admin/auth/login')
    .send({
      ...(options.email !== undefined ? { email: options.email } : { username: options.username }),
      password: options.password ?? TEST_PASSWORD,
      ...(options.keepSignedIn !== undefined ? { keepSignedIn: options.keepSignedIn } : {}),
    });
  if (first.status !== 200 || typeof first.body.data?.challengeToken !== 'string') return first;

  const query =
    options.email !== undefined ? { email: options.email } : { username: options.username };
  const user = await User.findOne(query).lean();
  if (!user) return first;

  return request(app)
    .post('/api/v1/admin/auth/login/verify')
    .send({
      challengeToken: first.body.data.challengeToken,
      code: await nextCode(user._id),
    });
}
