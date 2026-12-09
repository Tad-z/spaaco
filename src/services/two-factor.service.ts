import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import { AccountToken, User } from '../models/index.js';
import { config } from '../config/env.js';
import { AUTH } from '../config/constants.js';
import { ConflictError, UnauthenticatedError } from '../core/errors.js';
import { decryptSecret, encryptSecret } from '../helpers/crypto.helper.js';
import { randomToken, sha256 } from '../helpers/hash.helper.js';
import {
  generateBackupCodes,
  generateTotpSecret,
  normalizeBackupCode,
  otpauthUrl,
  verifyTotp,
} from '../helpers/totp.helper.js';
import { confirmPassword } from './password.service.js';
import { record } from './audit.service.js';
import type { IUser } from '../interfaces/user.interface.js';

/**
 * Two-step verification (ADR-080): required for every admin account.
 *
 * Sign-in is two requests. The password step leaves a single-use challenge;
 * the code step redeems it. No session exists in between, so a phished
 * password alone opens nothing — not even preview.
 */

export interface TwoFactorSetup {
  readonly secret: string;
  readonly otpauthUrl: string;
}

export interface LoginChallenge {
  readonly step: 'two_factor' | 'two_factor_setup';
  readonly challengeToken: string;
  readonly expiresIn: number;
  readonly setup: TwoFactorSetup | null;
}

const encrypt = (secret: string): string => encryptSecret(secret, config.ENCRYPTION_KEY);
const decrypt = (payload: string): string => decryptSecret(payload, config.ENCRYPTION_KEY);

/** Backup codes are keyed hashes: short codes, so a plain hash would be brute-forceable. */
const hashBackupCode = (code: string): string =>
  createHmac('sha256', config.ENCRYPTION_KEY).update(normalizeBackupCode(code)).digest('hex');

const setupFor = (user: Pick<IUser, 'email' | 'username'>, secret: string): TwoFactorSetup => ({
  secret,
  otpauthUrl: otpauthUrl(AUTH.totpIssuer, user.email ?? user.username, secret),
});

/** Ten new codes, returned once; only their hashes are kept. */
async function issueBackupCodes(userId: Types.ObjectId): Promise<string[]> {
  const codes = generateBackupCodes(AUTH.backupCodeCount);
  await User.updateOne(
    { _id: userId },
    { backupCodes: codes.map((code) => ({ hash: hashBackupCode(code), usedAt: null })) }
  );
  return codes;
}

/** The second step of a sign-in, for a user whose password was just checked. */
export async function createChallenge(user: IUser, keepSignedIn: boolean): Promise<LoginChallenge> {
  const token = randomToken();
  await AccountToken.create({
    user: user._id,
    purpose: 'login_challenge',
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + AUTH.challengeTtlSeconds * 1000),
    keepSignedIn,
  });

  if (user.twoFactorEnabled === true) {
    return {
      step: 'two_factor',
      challengeToken: token,
      expiresIn: AUTH.challengeTtlSeconds,
      setup: null,
    };
  }

  // Not enrolled yet: a fresh pending secret each time, confirmed by the code step.
  const secret = generateTotpSecret();
  await User.updateOne({ _id: user._id }, { totpPendingSecret: encrypt(secret) });
  return {
    step: 'two_factor_setup',
    challengeToken: token,
    expiresIn: AUTH.challengeTtlSeconds,
    setup: setupFor(user, secret),
  };
}

export interface ChallengeAnswer {
  readonly challengeToken: string;
  readonly code?: string | undefined;
  readonly backupCode?: string | undefined;
}

export interface VerifiedChallenge {
  readonly userId: Types.ObjectId;
  readonly keepSignedIn: boolean;
  /** Set after first-time setup only. */
  readonly backupCodes: string[] | null;
}

const wrongCode = (): UnauthenticatedError => new UnauthenticatedError('That code did not work');

/**
 * Accept a TOTP code at most once: the stored step only moves forward, and
 * the update is conditional on it, so two requests with one code cannot both win.
 */
async function acceptCode(
  userId: Types.ObjectId,
  encrypted: string | null | undefined,
  code: string
): Promise<boolean> {
  if (typeof encrypted !== 'string') return false;
  const step = verifyTotp(decrypt(encrypted), code, Date.now());
  if (step === null) return false;

  const claimed = await User.updateOne(
    { _id: userId, totpLastStep: { $lt: step } },
    { totpLastStep: step }
  );
  return claimed.modifiedCount === 1;
}

async function acceptBackupCode(userId: Types.ObjectId, code: string): Promise<boolean> {
  const hash = hashBackupCode(code);
  const claimed = await User.updateOne(
    { _id: userId, backupCodes: { $elemMatch: { hash, usedAt: null } } },
    { $set: { 'backupCodes.$[code].usedAt': new Date() } },
    { arrayFilters: [{ 'code.hash': hash, 'code.usedAt': null }] }
  );
  return claimed.modifiedCount === 1;
}

export async function verifyChallenge(answer: ChallengeAnswer): Promise<VerifiedChallenge> {
  const challenge = await AccountToken.findOne({
    tokenHash: sha256(answer.challengeToken),
    purpose: 'login_challenge',
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!challenge) throw new UnauthenticatedError('This sign-in has expired. Start again.');

  const user = await User.findById(challenge.user)
    .select('+totpSecret +totpPendingSecret isActive twoFactorEnabled')
    .lean<IUser | null>();
  if (!user?.isActive) throw new UnauthenticatedError('This sign-in has expired. Start again.');

  const setup = user.twoFactorEnabled !== true;
  let ok = false;
  if (answer.code !== undefined) {
    ok = await acceptCode(user._id, setup ? user.totpPendingSecret : user.totpSecret, answer.code);
  } else if (answer.backupCode !== undefined && !setup) {
    ok = await acceptBackupCode(user._id, answer.backupCode);
    if (ok)
      await record({
        actor: user._id,
        action: 'auth.backup_code.use',
        entity: 'User',
        entityId: user._id,
      });
  }

  if (!ok) {
    // Five wrong answers burn the challenge: back to the password.
    await AccountToken.updateOne({ _id: challenge._id }, [
      { $set: { attempts: { $add: ['$attempts', 1] } } },
      {
        $set: {
          usedAt: { $cond: [{ $gte: ['$attempts', AUTH.maxChallengeAttempts] }, '$$NOW', null] },
        },
      },
    ]);
    throw wrongCode();
  }

  // Single use: whoever claims it first wins.
  const claimed = await AccountToken.updateOne(
    { _id: challenge._id, usedAt: null },
    { usedAt: new Date() }
  );
  if (claimed.modifiedCount !== 1)
    throw new UnauthenticatedError('This sign-in has expired. Start again.');

  let backupCodes: string[] | null = null;
  if (setup) {
    await User.updateOne(
      { _id: user._id },
      {
        twoFactorEnabled: true,
        totpSecret: user.totpPendingSecret ?? null,
        totpPendingSecret: null,
      }
    );
    backupCodes = await issueBackupCodes(user._id);
    await record({
      actor: user._id,
      action: 'auth.two_factor.enable',
      entity: 'User',
      entityId: user._id,
    });
  }

  return { userId: user._id, keepSignedIn: challenge.keepSignedIn, backupCodes };
}

// --- trusted devices ---

interface DeviceClaims {
  sub: string;
  typ: 'device';
  iat?: number;
}

export const signDeviceToken = (userId: Types.ObjectId): string =>
  jwt.sign({ sub: userId.toString(), typ: 'device' }, config.JWT_ACCESS_SECRET, {
    expiresIn: AUTH.trustedDeviceDays * 86_400,
    audience: 'device',
  });

/** Whether a device cookie lets this user skip the code (ADR-080). */
export function isTrustedDevice(token: string | undefined, user: IUser): boolean {
  if (token === undefined || user.twoFactorEnabled !== true) return false;
  try {
    const claims = jwt.verify(token, config.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      audience: 'device',
    }) as Partial<DeviceClaims>;
    if (claims.typ !== 'device' || claims.sub !== user._id.toString() || claims.iat === undefined) {
      return false;
    }
    const revoked = [user.devicesRevokedAt, user.credentialsChangedAt].filter(
      (date): date is Date => date instanceof Date
    );
    return revoked.every((date) => claims.iat !== undefined && claims.iat * 1000 > date.getTime());
  } catch {
    return false;
  }
}

// --- "My account" ---

export async function startReenrolment(
  userId: Types.ObjectId,
  password: string
): Promise<TwoFactorSetup> {
  await confirmPassword(userId, password);
  const user = await User.findById(userId).select('email username').lean<IUser | null>();
  if (!user) throw new UnauthenticatedError();

  const secret = generateTotpSecret();
  await User.updateOne({ _id: userId }, { totpPendingSecret: encrypt(secret) });
  return setupFor(user, secret);
}

export async function completeReenrolment(userId: Types.ObjectId, code: string): Promise<string[]> {
  const user = await User.findById(userId).select('+totpPendingSecret').lean<IUser | null>();
  if (!user) throw new UnauthenticatedError();
  if (typeof user.totpPendingSecret !== 'string') {
    throw new ConflictError('Start the setup first', [
      { path: 'code', message: 'no setup is pending' },
    ]);
  }

  // A new secret starts its own step count.
  await User.updateOne({ _id: userId }, { totpLastStep: 0 });
  if (!(await acceptCode(userId, user.totpPendingSecret, code))) throw wrongCode();

  await User.updateOne(
    { _id: userId },
    {
      twoFactorEnabled: true,
      totpSecret: user.totpPendingSecret,
      totpPendingSecret: null,
      devicesRevokedAt: new Date(),
    }
  );
  await record({
    actor: userId,
    action: 'auth.two_factor.enable',
    entity: 'User',
    entityId: userId,
  });
  return issueBackupCodes(userId);
}

export async function regenerateBackupCodes(
  userId: Types.ObjectId,
  password: string
): Promise<string[]> {
  await confirmPassword(userId, password);
  const codes = await issueBackupCodes(userId);
  await record({
    actor: userId,
    action: 'auth.backup_codes.regenerate',
    entity: 'User',
    entityId: userId,
  });
  return codes;
}
