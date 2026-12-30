import { activitySummary } from '../helpers/activity-summary.helper.js';
import type {
  AccountLink,
  ActivityEntry,
  AdminUser,
  AdminUserDetail,
  AuditLogEntry,
  DeactivateResult,
  LoginChallenge,
  LoginVerifyResult,
} from '../types/api.js';
import type { IUser, UserWithPermissions } from '../interfaces/user.interface.js';
import type { IAuditLog } from '../interfaces/audit-log.interface.js';

/**
 * Admin account payloads.
 *
 * `passwordHash` is absent from the output type, so it cannot be returned even
 * by accident.
 */
export const toAdminUser = (user: UserWithPermissions): AdminUser => ({
  id: user._id.toString(),
  username: user.username,
  name: user.name,
  email: user.email ?? null,
  role: user.role,
  permissions: user.permissions,
  permissionsCustomised: user.permissionsCustomised,
  mustChangePassword: user.mustChangePassword === true,
  person: user.person?.toString() ?? null,
  status: !user.isActive ? 'deactivated' : user.invitePending === true ? 'invited' : 'active',
  twoFactorEnabled: user.twoFactorEnabled === true,
  isActive: user.isActive,
  lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
});

export const toAdminUserDetail = (
  user: UserWithPermissions & { unpublishedItems: number }
): AdminUserDetail => ({ ...toAdminUser(user), unpublishedItems: user.unpublishedItems });

export const toDeactivateResult = (result: {
  user: UserWithPermissions;
  reassigned: number;
}): DeactivateResult => ({ user: toAdminUser(result.user), reassigned: result.reassigned });

export const toLoginChallenge = (challenge: LoginChallenge): LoginChallenge => ({
  step: challenge.step,
  challengeToken: challenge.challengeToken,
  expiresIn: challenge.expiresIn,
});

export const toLoginVerifyResult = (result: {
  user: UserWithPermissions;
  tokens: { accessToken: string; expiresIn: number };
}): LoginVerifyResult => ({
  accessToken: result.tokens.accessToken,
  expiresIn: result.tokens.expiresIn,
  user: toAdminUser(result.user),
});

export const toAccountLink = (link: {
  purpose: 'password_reset';
  email: string | null;
  name: string;
  expiresAt: Date;
}): AccountLink => ({
  purpose: link.purpose,
  email: link.email,
  name: link.name,
  expiresAt: link.expiresAt.toISOString(),
});

export type AuditLogSource = Omit<IAuditLog, 'actor'> & {
  actor: Pick<IUser, '_id' | 'username' | 'name'> | null;
};

export const toAuditLogEntry = (entry: AuditLogSource): AuditLogEntry => ({
  id: entry._id.toString(),
  actor: entry.actor
    ? {
        id: entry.actor._id.toString(),
        username: entry.actor.username,
        name: entry.actor.name,
      }
    : null,
  action: entry.action,
  entity: entry.entity,
  entityId: entry.entityId?.toString() ?? null,
  meta: entry.meta,
  at: entry.at.toISOString(),
});

/** The page key or slug an entry is about; site settings have only the one. */
function entryKey(entry: AuditLogSource): string | null {
  if (entry.entity === 'Settings') return null;
  // An empty `meta` is minimised away when stored.
  const { key, slug } = (entry.meta as Record<string, unknown> | undefined) ?? {};
  if (typeof key === 'string') return key;
  return typeof slug === 'string' ? slug : null;
}

/** One line of the activity log (ADR-149). */
export const toActivityEntry = (
  entry: AuditLogSource & { title?: string | null }
): ActivityEntry => {
  const key = entryKey(entry);
  return {
    id: entry._id.toString(),
    at: entry.at.toISOString(),
    actor: entry.actor
      ? {
          id: entry.actor._id.toString(),
          username: entry.actor.username,
          name: entry.actor.name,
        }
      : null,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId?.toString() ?? null,
    key,
    title: entry.title ?? null,
    summary: activitySummary(entry.action, entry.title ?? key),
    changes:
      entry.changes?.map((change) => ({
        field: change.field,
        before: change.before ?? null,
        after: change.after ?? null,
      })) ?? null,
    changedFields: entry.changedFields ? [...entry.changedFields] : null,
    version: entry.version ?? null,
  };
};
