import type { Types } from 'mongoose';
import { Insight, User } from '../models/index.js';
import { AUTH } from '../config/constants.js';
import { ConflictError, ForbiddenError, UnauthenticatedError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import type { IUser, UserWithPermissions } from '../interfaces/user.interface.js';
import type { Permission } from '../constants/permissions.js';
import { permissionsFor, withPermissions } from './role.service.js';
import { confirmPassword, setPassword, verifyPassword } from './password.service.js';
import { issueSession, rotate } from './session.service.js';
import type { SessionTokens } from './session.service.js';
import {
  createChallenge,
  isTrustedDevice,
  signDeviceToken,
  verifyChallenge,
} from './two-factor.service.js';
import type { ChallengeAnswer, LoginChallenge } from './two-factor.service.js';
import { record } from './audit.service.js';

/**
 * Admin authentication.
 *
 * 1. A wrong password and an unknown account are indistinguishable to a
 *    caller, so the login form cannot enumerate who works at the firm.
 * 2. A password alone opens nothing: sign-in is password, then a code from
 *    the authenticator (ADR-080), except on a device trusted for 30 days.
 * 3. The guards reload the account on every request, so deactivation, a role
 *    change or a password change applies at once.
 */

export type { SessionTokens };

export async function withUserPermissions(user: IUser): Promise<UserWithPermissions> {
  const [resolved] = await withPermissions([user]);
  return resolved ?? { ...user, permissions: [] };
}

const invalidCredentials = (): UnauthenticatedError =>
  new UnauthenticatedError('Invalid email or password');

/**
 * Count a failed attempt, and lock the account once there are enough. The
 * count resets when a previous lockout has expired, so a lockout is a
 * fifteen-minute event rather than a latch.
 */
async function registerFailure(user: IUser): Promise<void> {
  const lockExpired = user.lockedUntil !== null && (user.lockedUntil?.getTime() ?? 0) <= Date.now();
  const failedLoginCount = (lockExpired ? 0 : user.failedLoginCount) + 1;
  const locked = failedLoginCount >= AUTH.maxFailedLogins;

  await User.updateOne(
    { _id: user._id },
    { failedLoginCount, lockedUntil: locked ? new Date(Date.now() + AUTH.lockoutMs) : null }
  );

  if (locked) {
    logger.warn({ userId: user._id.toString() }, 'account locked after repeated failures');
    await record({ actor: user._id, action: 'auth.lockout', entity: 'User', entityId: user._id });
  }
}

export interface LoginInput {
  readonly email?: string | undefined;
  readonly username?: string | undefined;
  readonly password: string;
  readonly keepSignedIn?: boolean | undefined;
  /** The `spa_device` cookie, if the browser sent one. */
  readonly deviceToken?: string | undefined;
}

/** By email, only when exactly one account has it; else by username. */
async function findForLogin(input: LoginInput): Promise<IUser | null> {
  const query =
    input.email !== undefined
      ? { email: input.email.toLowerCase() }
      : { username: (input.username ?? '').toLowerCase() };
  const found = await User.find(query).select('+passwordHash').limit(2).lean<IUser[]>();
  return found.length === 1 ? (found[0] ?? null) : null;
}

export interface SignedIn {
  readonly user: UserWithPermissions;
  readonly tokens: SessionTokens;
}

/** Issue a session after both factors, and record the sign-in. */
async function completeSignIn(user: IUser, keepSignedIn: boolean, via: string): Promise<SignedIn> {
  await User.updateOne({ _id: user._id }, { lastLoginAt: new Date() });
  const issued = await issueSession(user, keepSignedIn);
  const tokens: SessionTokens = {
    accessToken: issued.accessToken,
    expiresIn: issued.expiresIn,
    refreshToken: issued.refreshToken,
    refreshExpiresAt: issued.refreshExpiresAt,
    persistent: issued.persistent,
  };
  await record({
    actor: user._id,
    action: 'auth.login',
    entity: 'User',
    entityId: user._id,
    meta: { via },
  });
  return { user: await withUserPermissions(user), tokens };
}

/** Step one. Returns the second step, or a session on a trusted device. */
export async function login(
  input: LoginInput
): Promise<{ challenge: LoginChallenge } | { session: SignedIn }> {
  const user = await findForLogin(input);

  if (!user) {
    // Verify a dummy hash so a missing account takes as long as a wrong password.
    await verifyPassword(
      '$argon2id$v=19$m=65536,t=3,p=4$0000000000000000$0000000000000000',
      input.password
    );
    throw invalidCredentials();
  }

  // The password is checked before the account's state, and every failure
  // answers the same 401, so state is only disclosed to the password holder.
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    if (user.isActive) await registerFailure(user);
    throw invalidCredentials();
  }

  if (!user.isActive) throw new ForbiddenError('This account is disabled');
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new ForbiddenError('This account is temporarily locked. Try again later.');
  }

  await User.updateOne({ _id: user._id }, { failedLoginCount: 0, lockedUntil: null });

  const keepSignedIn = input.keepSignedIn === true;
  // Two-step is each person's choice (ADR-095): without it, the password is enough.
  if (user.twoFactorEnabled !== true) {
    return { session: await completeSignIn(user, keepSignedIn, 'password') };
  }
  // With it, only a new device is asked for a code.
  if (isTrustedDevice(input.deviceToken, user)) {
    return { session: await completeSignIn(user, keepSignedIn, 'trusted_device') };
  }

  return { challenge: await createChallenge(user, keepSignedIn) };
}

/** Step two: a code or a backup code against the challenge. */
export async function verifyLogin(
  answer: ChallengeAnswer
): Promise<SignedIn & { deviceToken: string }> {
  const verified = await verifyChallenge(answer);
  const user = await User.findById(verified.userId).lean<IUser | null>();
  if (!user?.isActive) throw new UnauthenticatedError('This sign-in has expired. Start again.');

  const via = answer.code !== undefined ? 'code' : 'backup_code';
  const signedIn = await completeSignIn(user, verified.keepSignedIn, via);
  // The device is remembered, so it is not asked again (ADR-095).
  return { ...signedIn, deviceToken: signDeviceToken(user._id) };
}

export async function refresh(presented: string): Promise<SignedIn> {
  const { user, tokens } = await rotate(presented);
  return { user: await withUserPermissions(user), tokens };
}

/** Your own password: needs the current one; ends every session. */
export async function changePassword(
  userId: Types.ObjectId,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  await confirmPassword(userId, currentPassword);
  await setPassword(userId, newPassword);
  await record({ actor: userId, action: 'auth.password.change', entity: 'User', entityId: userId });
}

/**
 * Reload a user for an authenticated request. Projected: this runs on every
 * admin call and every preview.
 */
export const getUserById = (userId: Types.ObjectId): Promise<IUser | null> =>
  User.findById(userId)
    .select(
      '_id username name email roles person isActive invitePending twoFactorEnabled lastLoginAt credentialsChangedAt'
    )
    .lean<IUser | null>();

/** The signed-in user, as `GET /auth/me` returns them. */
export async function getMe(userId: Types.ObjectId): Promise<UserWithPermissions> {
  const user = await getUserById(userId);
  if (!user) throw new UnauthenticatedError();
  return withUserPermissions(user);
}

/** Permissions for a set of role keys, for the guards (ADR-079). */
export const resolvePermissions = (roles: readonly string[]): Promise<Permission[]> =>
  permissionsFor(roles);

/**
 * Whether an insight is this user's own: they are its author through their
 * linked profile, or they created it (ADR-079). `write_insights` alone reaches
 * only these. A missing insight counts as theirs so the handler answers 404.
 */
export async function ownsInsight(
  insightId: string,
  user: { readonly id: Types.ObjectId; readonly person: Types.ObjectId | null }
): Promise<boolean> {
  const insight = await Insight.findById(insightId)
    .select('author createdBy')
    .lean<{ author?: Types.ObjectId | null; createdBy?: Types.ObjectId | null } | null>();

  if (!insight) return true;
  if (insight.createdBy?.equals(user.id) === true) return true;
  return user.person !== null && insight.author?.equals(user.person) === true;
}

export interface ProfileUpdate {
  readonly name?: string;
  readonly email?: string | null;
}

/**
 * Update your own display name and email. The email is where your role's
 * notifications go (ADR-043) and, since ADR-080, a sign-in identifier, so it
 * must not already belong to another account.
 */
export async function updateProfile(
  userId: Types.ObjectId,
  input: ProfileUpdate
): Promise<UserWithPermissions> {
  if (
    typeof input.email === 'string' &&
    (await User.exists({ email: input.email, _id: { $ne: userId } }))
  ) {
    throw new ConflictError('Another account uses that email', [
      { path: 'email', message: 'already in use' },
    ]);
  }

  const updated = await User.findByIdAndUpdate(
    userId,
    { $set: input },
    { new: true }
  ).lean<IUser | null>();
  if (!updated) throw new UnauthenticatedError();

  return withUserPermissions(updated);
}
