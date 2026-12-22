import argon2 from 'argon2';
import type { Types } from 'mongoose';
import { RefreshToken, User } from '../models/index.js';
import { AUTH } from '../config/constants.js';
import { UnauthenticatedError, ValidationError } from '../core/errors.js';
import type { IUser } from '../interfaces/user.interface.js';

/**
 * Passwords: hashing, and the one path every new password takes (ADR-080).
 *
 * A change, a reset and a one-time password all go through `setPassword`,
 * so the history rule and "signs out every other device" cannot be forgotten
 * by one of them.
 */

export const hashPassword = (plain: string): Promise<string> =>
  argon2.hash(plain, { type: argon2.argon2id });

export async function verifyPassword(
  hash: string | null | undefined,
  plain: string
): Promise<boolean> {
  if (typeof hash !== 'string' || hash === '') return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    // A malformed stored hash is a failed verification, not a crash.
    return false;
  }
}

/** End every session and trusted device, and every access token already issued. */
export async function signOutEverywhere(userId: Types.ObjectId): Promise<void> {
  const now = new Date();
  await User.updateOne({ _id: userId }, { credentialsChangedAt: now, devicesRevokedAt: now });
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: now });
}

/**
 * Store a new password: not the current one nor one of the four before it,
 * then sign out everywhere. The minimum length is the validator's job.
 */
export async function setPassword(userId: Types.ObjectId, plain: string): Promise<void> {
  const user = await User.findById(userId)
    .select('+passwordHash +passwordHistory')
    .lean<IUser | null>();
  if (!user) throw new UnauthenticatedError();

  const previous = [user.passwordHash, ...(user.passwordHistory ?? [])].filter(
    (hash): hash is string => typeof hash === 'string' && hash !== ''
  );

  for (const hash of previous.slice(0, AUTH.passwordHistory + 1)) {
    if (await verifyPassword(hash, plain)) {
      throw new ValidationError('Choose a password you have not used recently', [
        { path: 'password', message: 'must not be one of your last five passwords' },
      ]);
    }
  }

  await User.updateOne(
    { _id: userId },
    {
      passwordHash: await hashPassword(plain),
      passwordHistory: previous.slice(0, AUTH.passwordHistory),
      invitePending: false,
      // Choosing your own password ends a one-time password's hold (ADR-161).
      mustChangePassword: false,
      failedLoginCount: 0,
      lockedUntil: null,
    }
  );
  await signOutEverywhere(userId);
}

/** Check the signed-in user's current password, for "My account" actions. */
export async function confirmPassword(userId: Types.ObjectId, plain: string): Promise<void> {
  const user = await User.findById(userId).select('+passwordHash').lean<IUser | null>();
  if (!user || !(await verifyPassword(user.passwordHash, plain))) {
    throw new UnauthenticatedError('Current password is incorrect');
  }
}

/**
 * The IT manager's one-time password (ADR-161): stored like any password,
 * signing the user out everywhere, and held until they choose their own.
 */
export async function setTemporaryPassword(userId: Types.ObjectId, plain: string): Promise<void> {
  await setPassword(userId, plain);
  await User.updateOne({ _id: userId }, { mustChangePassword: true });
}
