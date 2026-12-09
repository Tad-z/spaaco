import { Role, User } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import {
  BUILT_IN_ROLES,
  ROLE_PERMISSIONS,
  isBuiltInRole,
  type Permission,
} from '../constants/permissions.js';
import { record } from './audit.service.js';
import type { Types } from 'mongoose';
import type { IRole } from '../interfaces/role.interface.js';

/**
 * Roles and what they grant (ADR-079).
 *
 * The six built-in roles are constants; custom roles are documents. A user's
 * permissions are the union over their roles, resolved on every request so a
 * role edit takes effect at once, like a deactivation does.
 */

export interface RoleView {
  readonly key: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly permissions: readonly Permission[];
  readonly userCount: number;
}

/** The union of permissions over a set of role keys. Unknown keys grant nothing. */
export async function permissionsFor(roles: readonly string[]): Promise<Permission[]> {
  const granted = new Set<Permission>();
  const custom: string[] = [];

  for (const key of roles) {
    if (isBuiltInRole(key)) ROLE_PERMISSIONS[key].forEach((p) => granted.add(p));
    else custom.push(key);
  }

  if (custom.length > 0) {
    const docs = await Role.find({ key: { $in: custom } })
      .select('permissions')
      .lean<Pick<IRole, 'permissions'>[]>();
    for (const doc of docs) doc.permissions.forEach((p) => granted.add(p));
  }

  return [...granted];
}

/** Attach each user's resolved permissions, with one query for custom roles. */
export async function withPermissions<T extends { roles: string[] }>(
  users: readonly T[]
): Promise<(T & { permissions: Permission[] })[]> {
  const customKeys = [...new Set(users.flatMap((u) => u.roles.filter((r) => !isBuiltInRole(r))))];
  const custom = new Map<string, readonly Permission[]>();

  if (customKeys.length > 0) {
    const docs = await Role.find({ key: { $in: customKeys } })
      .select('key permissions')
      .lean<Pick<IRole, 'key' | 'permissions'>[]>();
    for (const doc of docs) custom.set(doc.key, doc.permissions);
  }

  return users.map((user) => {
    const granted = new Set<Permission>();
    for (const key of user.roles) {
      const list = isBuiltInRole(key) ? ROLE_PERMISSIONS[key] : (custom.get(key) ?? []);
      list.forEach((p) => granted.add(p));
    }
    return { ...user, permissions: [...granted] };
  });
}

/** Refuse a role key that is neither built in nor a custom role. */
export async function assertRolesExist(roles: readonly string[]): Promise<void> {
  const custom = roles.filter((key) => !isBuiltInRole(key));
  if (custom.length === 0) return;

  const found = await Role.find({ key: { $in: custom } })
    .select('key')
    .lean<{ key: string }[]>();
  const known = new Set(found.map((doc) => doc.key));
  const missing = custom.filter((key) => !known.has(key));

  if (missing.length > 0) {
    throw new ValidationError('Unknown role', [
      { path: 'roles', message: `no such role: ${missing.join(', ')}` },
    ]);
  }
}

async function countHolders(keys: readonly string[]): Promise<Map<string, number>> {
  const rows = await User.aggregate<{ _id: string; count: number }>([
    { $match: { roles: { $in: keys } } },
    { $unwind: '$roles' },
    { $match: { roles: { $in: keys } } },
    { $group: { _id: '$roles', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [row._id, row.count]));
}

export async function listRoles(): Promise<RoleView[]> {
  const custom = await Role.find().sort({ name: 1 }).lean<IRole[]>();
  const keys = [...BUILT_IN_ROLES.values, ...custom.map((doc) => doc.key)];
  const counts = await countHolders(keys);

  return [
    ...BUILT_IN_ROLES.values.map((key) => ({
      key,
      name: BUILT_IN_ROLES.labels[key],
      builtIn: true,
      permissions: ROLE_PERMISSIONS[key],
      userCount: counts.get(key) ?? 0,
    })),
    ...custom.map((doc) => toView(doc, counts.get(doc.key) ?? 0)),
  ];
}

const toView = (doc: IRole, userCount: number): RoleView => ({
  key: doc.key,
  name: doc.name,
  builtIn: false,
  permissions: doc.permissions,
  userCount,
});

/** "Events coordinator" → `events_coordinator`. */
const keyFrom = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+|_+$/g, '')
    .slice(0, 40);

export interface RoleInput {
  readonly name: string;
  readonly permissions: readonly Permission[];
}

export async function createRole(input: RoleInput, actor: Types.ObjectId): Promise<RoleView> {
  const key = keyFrom(input.name);

  if (key.length < 2) {
    throw new ValidationError('Invalid role name', [
      { path: 'name', message: 'must contain at least two letters' },
    ]);
  }
  if (isBuiltInRole(key) || (await Role.exists({ key }))) {
    throw new ConflictError('A role with that name already exists', [
      { path: 'name', message: `the key ${key} is taken` },
    ]);
  }

  const created = await Role.create({ key, name: input.name, permissions: input.permissions });
  await record({
    actor,
    action: 'role.create',
    entity: 'Role',
    entityId: created._id,
    meta: { key },
  });

  return toView(created.toObject<IRole>(), 0);
}

function refuseBuiltIn(key: string): void {
  if (isBuiltInRole(key)) {
    throw new ConflictError('Built-in roles cannot be changed', [
      { path: 'key', message: 'the six built-in roles are fixed (ADR-079)' },
    ]);
  }
}

export async function updateRole(
  key: string,
  input: Partial<RoleInput>,
  actor: Types.ObjectId
): Promise<RoleView> {
  refuseBuiltIn(key);

  const updated = await Role.findOneAndUpdate(
    { key },
    { $set: input },
    { new: true }
  ).lean<IRole | null>();
  if (!updated) throw new NotFoundError('Role');

  await record({
    actor,
    action: 'role.update',
    entity: 'Role',
    entityId: updated._id,
    meta: { key, permissions: updated.permissions },
  });

  const counts = await countHolders([key]);
  return toView(updated, counts.get(key) ?? 0);
}

export async function deleteRole(key: string, actor: Types.ObjectId): Promise<void> {
  refuseBuiltIn(key);

  const role = await Role.findOne({ key }).select('_id').lean<{ _id: Types.ObjectId } | null>();
  if (!role) throw new NotFoundError('Role');

  const holders = await User.countDocuments({ roles: key });
  if (holders > 0) {
    throw new ConflictError('This role is still held', [
      { path: 'key', message: `${String(holders)} account(s) hold this role` },
    ]);
  }

  await Role.deleteOne({ _id: role._id });
  await record({ actor, action: 'role.delete', entity: 'Role', entityId: role._id, meta: { key } });
}
