import type { Types } from 'mongoose';
import { AccountToken, User } from '../models/index.js';
import { AUTH } from '../config/constants.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { randomToken, sha256 } from '../helpers/hash.helper.js';
import { resetEmail } from '../templates/emails/account.template.js';
import { hashPassword, setPassword, setTemporaryPassword } from './password.service.js';
import { sendMail } from './notify.service.js';
import { record } from './audit.service.js';
import { fieldChanges } from '../helpers/audit-diff.helper.js';
import { assertPersonLinkable } from './user.service.js';
import { assertRoleExists } from './role.service.js';
import { withUserPermissions } from './auth.service.js';
import type { IUser, UserWithPermissions } from '../interfaces/user.interface.js';
import type { AccountTokenPurpose } from '../interfaces/account-token.interface.js';
import type { Permission } from '../constants/permissions.js';

/**
 * New accounts with a one-time password (ADR-161), and password resets
 * (ADR-080).
 *
 * The IT manager adds a person with a one-time password, which they replace
 * at first sign-in. A reset is an emailed link carrying a random token, stored
 * only as a hash, single use and valid for 30 minutes; a new one voids the
 * earlier ones.
 */

type LinkPurpose = Extract<AccountTokenPurpose, 'password_reset'>;

const TTL_MS: Record<LinkPurpose, number> = {
  password_reset: AUTH.resetTtlMinutes * 60_000,
};

async function issueLink(userId: Types.ObjectId, purpose: LinkPurpose): Promise<string> {
  const now = new Date();
  await AccountToken.updateMany({ user: userId, purpose, usedAt: null }, { usedAt: now });

  const token = randomToken();
  await AccountToken.create({
    user: userId,
    purpose,
    tokenHash: sha256(token),
    expiresAt: new Date(now.getTime() + TTL_MS[purpose]),
  });
  return token;
}

const badLink = (): ValidationError =>
  new ValidationError('This link has expired or has already been used', [
    { path: 'token', message: 'expired, used or unknown' },
  ]);

const liveLink = (token: string): Record<string, unknown> => ({
  tokenHash: sha256(token),
  purpose: 'password_reset',
  usedAt: null,
  expiresAt: { $gt: new Date() },
});

/** Mark a link used in the same operation that finds it, so it works once. */
async function redeem(token: string, purpose: LinkPurpose): Promise<{ user: Types.ObjectId }> {
  const claimed = await AccountToken.findOneAndUpdate(
    { ...liveLink(token), purpose },
    { usedAt: new Date() }
  ).lean<{ user: Types.ObjectId } | null>();
  if (!claimed) throw badLink();
  return claimed;
}

export interface CreateUserInput {
  readonly name: string;
  readonly username: string;
  readonly role: string;
  readonly temporaryPassword: string;
  readonly email?: string | null | undefined;
  readonly person?: string | null | undefined;
  /** The IT manager's pick (ADR-148); absent or null uses the role's. */
  readonly permissions?: readonly Permission[] | null | undefined;
}

/** Add a person with a one-time password they must replace (ADR-161). */
export async function createUser(
  input: CreateUserInput,
  actor: Types.ObjectId
): Promise<UserWithPermissions> {
  const email = typeof input.email === 'string' ? input.email.toLowerCase() : null;
  if (email !== null && (await User.exists({ email }))) {
    throw new ConflictError('An account with that email already exists', [
      { path: 'email', message: 'already in use' },
    ]);
  }
  if (await User.exists({ username: input.username })) {
    throw new ConflictError('An account with that username already exists', [
      { path: 'username', message: 'already in use' },
    ]);
  }
  await assertRoleExists(input.role);
  await assertPersonLinkable(input.person);

  const created = await User.create({
    username: input.username,
    name: input.name,
    email,
    passwordHash: await hashPassword(input.temporaryPassword),
    mustChangePassword: true,
    role: input.role,
    person: input.person ?? null,
    ...(Array.isArray(input.permissions) ? { permissions: input.permissions } : {}),
  });

  await record({
    actor,
    action: 'user.create',
    entity: 'User',
    entityId: created._id,
    changes: [
      ...fieldChanges({}, created.toObject<IUser>() as unknown as Record<string, unknown>, [
        'role',
        'permissions',
      ]),
      { field: 'password', before: null, after: null },
    ],
  });

  return withUserPermissions(created.toObject<IUser>());
}

/** A new one-time password for someone who forgot theirs (ADR-161). */
export async function giveTemporaryPassword(
  id: string,
  temporaryPassword: string,
  actor: Types.ObjectId
): Promise<UserWithPermissions> {
  const user = await User.findById(id).select('_id').lean<{ _id: Types.ObjectId } | null>();
  if (!user) throw new NotFoundError('User');

  await setTemporaryPassword(user._id, temporaryPassword);
  await record({
    actor,
    action: 'user.temporary_password',
    entity: 'User',
    entityId: user._id,
    changes: [{ field: 'password', before: null, after: null }],
  });

  const updated = await User.findById(user._id).lean<IUser | null>();
  if (!updated) throw new NotFoundError('User');
  return withUserPermissions(updated);
}

async function sendReset(user: IUser): Promise<void> {
  if (typeof user.email !== 'string') return;
  const token = await issueLink(user._id, 'password_reset');
  await sendMail({ to: user.email, ...resetEmail(user.name, token, AUTH.resetTtlMinutes) });
}

/** Always succeeds from the caller's point of view: no account enumeration. */
export async function forgotPassword(email: string): Promise<void> {
  const found = await User.find({
    email: email.toLowerCase(),
    isActive: true,
    invitePending: { $ne: true },
  })
    .select('name email')
    .limit(2)
    .lean<IUser[]>();
  const user = found.length === 1 ? found[0] : undefined;
  if (!user) return;

  await sendReset(user);
  await record({
    actor: user._id,
    action: 'auth.password_reset.request',
    entity: 'User',
    entityId: user._id,
  });
}

/** An administrator sends someone a reset link (the U2 "Reset password"). */
export async function sendResetFor(id: string, actor: Types.ObjectId): Promise<void> {
  const user = await User.findById(id).select('name email isActive').lean<IUser | null>();
  if (!user) throw new NotFoundError('User');
  if (!user.isActive || typeof user.email !== 'string') {
    throw new ConflictError('This account has no email or is not active', [
      { path: 'email', message: 'a reset needs an active account with an email' },
    ]);
  }

  await sendReset(user);
  await record({ actor, action: 'user.password_reset.send', entity: 'User', entityId: user._id });
}

export async function resetPassword(token: string, password: string): Promise<void> {
  const { user } = await redeem(token, 'password_reset');
  await setPassword(user, password);
  await record({
    actor: user,
    action: 'auth.password_reset',
    entity: 'User',
    entityId: user,
    changes: [{ field: 'password', before: null, after: null }],
  });
}

export interface LinkInfo {
  readonly purpose: LinkPurpose;
  readonly email: string | null;
  readonly name: string;
  readonly expiresAt: Date;
}

/** Who a link is for, without using it up. */
export async function checkLink(token: string): Promise<LinkInfo> {
  const link = await AccountToken.findOne(liveLink(token)).lean<{
    user: Types.ObjectId;
    purpose: LinkPurpose;
    expiresAt: Date;
  } | null>();
  if (!link) throw badLink();

  const user = await User.findById(link.user).select('name email').lean<IUser | null>();
  if (!user) throw badLink();

  return {
    purpose: link.purpose,
    email: user.email ?? null,
    name: user.name,
    expiresAt: link.expiresAt,
  };
}
