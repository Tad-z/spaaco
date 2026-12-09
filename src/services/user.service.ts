import type { Types } from 'mongoose';
import { Person, User } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { withUserPermissions } from './auth.service.js';
import { withPermissions } from './role.service.js';
import { signOutEverywhere } from './password.service.js';
import type { IUser, UserWithPermissions } from '../interfaces/user.interface.js';

/**
 * Admin account management. `users_roles_settings` only; the routes enforce
 * that. Inviting is in `account.service.ts`; role changes and deactivation in
 * `user-lifecycle.service.ts`.
 */

/** The role that can always get back in; the last active holder is protected. */
export const SUPER_ADMIN = 'super_admin';

/**
 * Check a person link: the profile exists and no other account holds it, since
 * "edit own profile" must mean one account per profile (ADR-079).
 */
export async function assertPersonLinkable(
  person: string | null | undefined,
  userId?: string
): Promise<void> {
  if (person === undefined || person === null) return;

  if (!(await Person.exists({ _id: person }))) {
    throw new ValidationError('Unknown profile', [
      { path: 'person', message: 'no People profile with this id' },
    ]);
  }

  const holder = await User.findOne({ person, ...(userId ? { _id: { $ne: userId } } : {}) })
    .select('_id')
    .lean<{ _id: Types.ObjectId } | null>();
  if (holder) {
    throw new ConflictError('That profile is already linked to another account', [
      { path: 'person', message: 'already linked' },
    ]);
  }
}

/**
 * Would losing this user's super-admin role, or the account, leave the firm
 * with no way in? The only remedy then is a developer with database access.
 */
export async function isLastSuperAdmin(id: string): Promise<boolean> {
  const target = await User.findById(id).select('roles isActive').lean<IUser | null>();
  if (!target?.roles.includes(SUPER_ADMIN) || !target.isActive) return false;

  const others = await User.countDocuments({
    _id: { $ne: target._id },
    roles: SUPER_ADMIN,
    isActive: true,
  });
  return others === 0;
}

export const lastSuperAdminConflict = (): ConflictError =>
  new ConflictError(
    'This is the only active super admin. Promote another account before changing this one.',
    [{ path: 'roles', message: 'the last super admin cannot be removed' }]
  );

export interface ListUsersOptions {
  readonly page: number;
  readonly pageSize: number;
}

export async function listUsers(
  options: ListUsersOptions
): Promise<{ items: UserWithPermissions[]; total: number }> {
  const [items, total] = await Promise.all([
    User.find()
      .sort({ createdAt: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<IUser[]>(),
    User.countDocuments(),
  ]);

  return { items: await withPermissions(items), total };
}

export interface UpdateUserInput {
  readonly name?: string;
  readonly person?: string | null;
}

export async function updateUser(id: string, input: UpdateUserInput): Promise<UserWithPermissions> {
  await assertPersonLinkable(input.person, id);

  const updated = await User.findByIdAndUpdate(id, input, {
    new: true,
    runValidators: true,
  }).lean<IUser | null>();
  if (!updated) throw new NotFoundError('User');

  return withUserPermissions(updated);
}

/**
 * End every session a user holds, without changing their password: what a
 * responder to a compromised account needs. Revokes the refresh chain, every
 * trusted device, and the access token already issued (`credentialsChangedAt`).
 */
export async function revokeUserSessions(id: string): Promise<IUser> {
  const user = await User.findById(id).lean<IUser | null>();
  if (!user) throw new NotFoundError('User');

  await signOutEverywhere(user._id);
  return user;
}
