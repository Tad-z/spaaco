import mongoose from 'mongoose';
import type { Model, Types } from 'mongoose';
import { User } from '../models/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import { withUserPermissions } from './auth.service.js';
import { assertRolesExist } from './role.service.js';
import { signOutEverywhere } from './password.service.js';
import { listAuditLogs, record } from './audit.service.js';
import type { AuditLogWithActor } from './audit.service.js';
import { isLastSuperAdmin, lastSuperAdminConflict, SUPER_ADMIN } from './user.service.js';
import type { IUser, UserWithPermissions } from '../interfaces/user.interface.js';

/**
 * A user's lifecycle after the invitation (ADR-080): role changes with a note,
 * deactivation and reactivation, and the activity list.
 */

const contentModels = (): Model<unknown>[] =>
  [...new Set(Object.values(CONTENT_COLLECTIONS).map((c) => c.model))].map(
    (name) => mongoose.model(name) as unknown as Model<unknown>
  );

/** Content items this user created that are not live. Published work is never moved. */
const unpublishedBy = (userId: Types.ObjectId): Record<string, unknown> => ({
  createdBy: userId,
  status: { $ne: 'published' },
});

async function countUnpublished(userId: Types.ObjectId): Promise<number> {
  const counts = await Promise.all(
    contentModels().map((model) => model.countDocuments(unpublishedBy(userId)))
  );
  return counts.reduce((sum, n) => sum + n, 0);
}

export async function getUserDetail(
  id: string
): Promise<UserWithPermissions & { unpublishedItems: number }> {
  const user = await User.findById(id).lean<IUser | null>();
  if (!user) throw new NotFoundError('User');

  return {
    ...(await withUserPermissions(user)),
    unpublishedItems: await countUnpublished(user._id),
  };
}

export async function changeRole(
  id: string,
  role: string,
  note: string | null | undefined,
  actor: Types.ObjectId
): Promise<UserWithPermissions> {
  await assertRolesExist([role]);
  const before = await User.findById(id).select('roles').lean<IUser | null>();
  if (!before) throw new NotFoundError('User');
  if (role !== SUPER_ADMIN && (await isLastSuperAdmin(id))) throw lastSuperAdminConflict();

  const updated = await User.findByIdAndUpdate(
    id,
    { roles: [role] },
    { new: true }
  ).lean<IUser | null>();
  if (!updated) throw new NotFoundError('User');

  await record({
    actor,
    action: 'user.role.change',
    entity: 'User',
    entityId: updated._id,
    meta: { from: before.roles, to: [role], note: note ?? null },
  });
  return withUserPermissions(updated);
}

export async function deactivateUser(
  id: string,
  reassignTo: string | null | undefined,
  actor: Types.ObjectId
): Promise<{ user: UserWithPermissions; reassigned: number }> {
  const target = await User.findById(id).select('_id isActive').lean<IUser | null>();
  if (!target) throw new NotFoundError('User');
  if (target._id.equals(actor)) {
    throw new ConflictError('You cannot deactivate your own account');
  }
  if (await isLastSuperAdmin(id)) throw lastSuperAdminConflict();

  let heir: Types.ObjectId | null = null;
  if (reassignTo !== undefined && reassignTo !== null) {
    const found = await User.findOne({ _id: reassignTo, isActive: true })
      .select('_id')
      .lean<{ _id: Types.ObjectId } | null>();
    if (!found || found._id.equals(target._id)) {
      throw new ValidationError('Choose another active user', [
        { path: 'reassignTo', message: 'must be another active user' },
      ]);
    }
    heir = found._id;
  }

  await User.updateOne({ _id: target._id }, { isActive: false, deactivatedAt: new Date() });
  await signOutEverywhere(target._id);

  let reassigned = 0;
  if (heir !== null) {
    const moved = await Promise.all(
      contentModels().map((model) =>
        model.updateMany(unpublishedBy(target._id), { $set: { createdBy: heir } })
      )
    );
    reassigned = moved.reduce((sum, result) => sum + result.modifiedCount, 0);
  }

  await record({
    actor,
    action: 'user.deactivate',
    entity: 'User',
    entityId: target._id,
    meta: { reassignedTo: heir?.toString() ?? null, reassigned },
  });

  const user = await User.findById(target._id).lean<IUser | null>();
  if (!user) throw new NotFoundError('User');
  return { user: await withUserPermissions(user), reassigned };
}

export async function reactivateUser(
  id: string,
  actor: Types.ObjectId
): Promise<UserWithPermissions> {
  const user = await User.findByIdAndUpdate(
    id,
    { isActive: true, deactivatedAt: null, failedLoginCount: 0, lockedUntil: null },
    { new: true }
  ).lean<IUser | null>();
  if (!user) throw new NotFoundError('User');

  await record({ actor, action: 'user.reactivate', entity: 'User', entityId: user._id });
  return withUserPermissions(user);
}

export async function listUserActivity(
  id: string,
  options: { readonly page: number; readonly pageSize: number }
): Promise<{ items: AuditLogWithActor[]; total: number }> {
  if (!(await User.exists({ _id: id }))) throw new NotFoundError('User');
  return listAuditLogs({ actor: id, page: options.page, pageSize: options.pageSize });
}
