import type { Types } from 'mongoose';
import { AccountToken, User } from '../models/index.js';
import { AUTH } from '../config/constants.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { randomToken, sha256 } from '../helpers/hash.helper.js';
import { inviteEmail, resetEmail } from '../templates/emails/account.template.js';
import { setPassword } from './password.service.js';
import { sendMail } from './notify.service.js';
import { record } from './audit.service.js';
import { assertPersonLinkable } from './user.service.js';
import { assertRolesExist } from './role.service.js';
import { withUserPermissions } from './auth.service.js';
import type { IUser, UserWithPermissions } from '../interfaces/user.interface.js';
import type { AccountTokenPurpose } from '../interfaces/account-token.interface.js';

/**
 * Invitations and password resets (ADR-080).
 *
 * Both are emailed links carrying a random token, stored only as a hash,
 * single use and expiring: 7 days for an invitation, 30 minutes for a reset.
 * Issuing a new link of either kind voids the user's earlier ones.
 */

type LinkPurpose = Exclude<AccountTokenPurpose, 'login_challenge'>;

const TTL_MS: Record<LinkPurpose, number> = {
  invite: AUTH.inviteTtlDays * 86_400_000,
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
  purpose: { $in: ['invite', 'password_reset'] },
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

/** Derive a free username from an email's local part. */
async function usernameFrom(email: string): Promise<string> {
  const base =
    (email.split('@')[0] ?? 'user')
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .replace(/^[^a-z]+/, '')
      .slice(0, 34) || 'user';

  for (let n = 0; n < 100; n += 1) {
    const candidate = n === 0 ? base : `${base}${String(n + 1)}`;
    if (!(await User.exists({ username: candidate }))) return candidate;
  }
  return `${base}-${randomToken().slice(0, 4).toLowerCase()}`;
}

export interface InviteInput {
  readonly email: string;
  readonly name: string;
  readonly username?: string | undefined;
  readonly roles: string[];
  readonly person?: string | null | undefined;
}

export async function inviteUser(
  input: InviteInput,
  actor: Types.ObjectId
): Promise<UserWithPermissions> {
  const email = input.email.toLowerCase();
  if (await User.exists({ email })) {
    throw new ConflictError('An account with that email already exists', [
      { path: 'email', message: 'already in use' },
    ]);
  }
  if (input.username !== undefined && (await User.exists({ username: input.username }))) {
    throw new ConflictError('An account with that username already exists', [
      { path: 'username', message: 'already in use' },
    ]);
  }
  await assertRolesExist(input.roles);
  await assertPersonLinkable(input.person);

  const created = await User.create({
    username: input.username ?? (await usernameFrom(email)),
    name: input.name,
    email,
    passwordHash: null,
    invitePending: true,
    roles: input.roles,
    person: input.person ?? null,
  });

  const token = await issueLink(created._id, 'invite');
  await sendMail({ to: email, ...inviteEmail(input.name, token, AUTH.inviteTtlDays) });
  await record({ actor, action: 'user.invite', entity: 'User', entityId: created._id });

  return withUserPermissions(created.toObject<IUser>());
}

export async function resendInvite(id: string, actor: Types.ObjectId): Promise<void> {
  const user = await User.findById(id).select('name email invitePending').lean<IUser | null>();
  if (!user) throw new NotFoundError('User');
  if (user.invitePending !== true || typeof user.email !== 'string') {
    throw new ConflictError('This account has already accepted its invitation');
  }

  const token = await issueLink(user._id, 'invite');
  await sendMail({ to: user.email, ...inviteEmail(user.name, token, AUTH.inviteTtlDays) });
  await record({
    actor,
    action: 'user.invite',
    entity: 'User',
    entityId: user._id,
    meta: { resend: true },
  });
}

export async function acceptInvite(token: string, password: string): Promise<void> {
  const { user } = await redeem(token, 'invite');
  await setPassword(user, password);
  await record({ actor: user, action: 'user.invite.accept', entity: 'User', entityId: user });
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
  await record({ actor: user, action: 'auth.password_reset', entity: 'User', entityId: user });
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
