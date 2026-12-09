import type {
  AccountLink,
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
  roles: user.roles,
  permissions: user.permissions,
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
  setup: challenge.setup
    ? { secret: challenge.setup.secret, otpauthUrl: challenge.setup.otpauthUrl }
    : null,
});

export const toLoginVerifyResult = (result: {
  user: UserWithPermissions;
  tokens: { accessToken: string; expiresIn: number };
  backupCodes: string[] | null;
}): LoginVerifyResult => ({
  accessToken: result.tokens.accessToken,
  expiresIn: result.tokens.expiresIn,
  user: toAdminUser(result.user),
  backupCodes: result.backupCodes,
});

export const toAccountLink = (link: {
  purpose: 'invite' | 'password_reset';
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
