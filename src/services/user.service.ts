import type { Types } from 'mongoose';
import { Person, User } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { hashPassword, revokeAllSessions, withUserPermissions } from './auth.service.js';
import { assertRolesExist, withPermissions } from './role.service.js';
import type { IUser, UserWithPermissions } from '../interfaces/user.interface.js';

/** Admin account management. `users_roles_settings` only; the routes enforce that. */

/** The role that can always get back in; the last active holder is protected. */
const SUPER_ADMIN = 'super_admin';

/**
 * Check a person link: the profile exists and no other account holds it, since
 * "edit own profile" must mean one account per profile (ADR-079).
 */
async function assertPersonLinkable(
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

export interface CreateUserInput {
  readonly username: string;
  readonly name: string;
  readonly email?: string | null;
  readonly password: string;
  readonly roles: string[];
  readonly person?: string | null;
}

export async function createUser(input: CreateUserInput): Promise<UserWithPermissions> {
  const username = input.username.toLowerCase();
  await assertRolesExist(input.roles);
  await assertPersonLinkable(input.person);

  if (await User.exists({ username })) {
    throw new ConflictError('An account with that username already exists');
  }

  const created = await User.create({
    username,
    name: input.name,
    email: input.email ?? null,
    passwordHash: await hashPassword(input.password),
    roles: input.roles,
    person: input.person ?? null,
  });

  return withUserPermissions(created.toObject<IUser>());
}

export interface UpdateUserInput {
  readonly name?: string;
  readonly roles?: string[];
  readonly isActive?: boolean;
  readonly person?: string | null;
}

/**
 * Would this change leave the firm with no way in?
 *
 * Demoting or deactivating the last administrator locks the firm out of its
 * own dashboard, and the only remedy is a developer with database access. It
 * is an easy mistake to make while tidying up accounts, so it is refused.
 */
async function wouldRemoveLastAdmin(id: string, input: UpdateUserInput): Promise<boolean> {
  const losingAdmin =
    input.isActive === false || (input.roles !== undefined && !input.roles.includes(SUPER_ADMIN));

  if (!losingAdmin) return false;

  const target = await User.findById(id).select('roles isActive').lean<IUser | null>();
  if (!target?.roles.includes(SUPER_ADMIN) || !target.isActive) return false;

  const others = await User.countDocuments({
    _id: { $ne: target._id },
    roles: SUPER_ADMIN,
    isActive: true,
  });

  return others === 0;
}

export async function updateUser(id: string, input: UpdateUserInput): Promise<UserWithPermissions> {
  if (input.roles !== undefined) await assertRolesExist(input.roles);
  await assertPersonLinkable(input.person, id);

  if (await wouldRemoveLastAdmin(id, input)) {
    throw new ConflictError(
      'This is the only active super admin. Promote another account before changing this one.',
      [{ path: 'roles', message: 'the last super admin cannot be removed' }]
    );
  }

  const updated = await User.findByIdAndUpdate(id, input, {
    new: true,
    runValidators: true,
  }).lean<IUser | null>();

  if (!updated) throw new NotFoundError('User');

  // Deactivating must end the sessions the user already holds, or they keep
  // working until their refresh token happens to expire.
  if (input.isActive === false) await revokeAllSessions(updated._id);

  return withUserPermissions(updated);
}

/**
 * End every session a user holds, without changing their password.
 *
 * The procedure for a compromised account said "change the password", which
 * no administrator could actually do — `POST /admin/auth/password` needs the
 * current password and only ever acts on the caller's own account. So the one
 * step that ended the compromise was unavailable to the person responding to
 * it, and unavailable to the victim if the attacker had already changed it.
 *
 * This revokes the refresh chain and stamps `credentialsChangedAt`, which is
 * what makes the access token already in the attacker's hands stop working on
 * its next request rather than in fifteen minutes.
 */
export async function revokeUserSessions(id: string): Promise<IUser> {
  const user = await User.findByIdAndUpdate(
    id,
    { credentialsChangedAt: new Date() },
    { new: true }
  ).lean<IUser | null>();

  if (!user) throw new NotFoundError('User');

  await revokeAllSessions(user._id);

  return user;
}
