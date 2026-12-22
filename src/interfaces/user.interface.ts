import type { Types } from 'mongoose';
import type { INotificationPreferences } from './notification.interface.js';
import type { Permission } from '../constants/permissions.js';

/**
 * An admin account.
 *
 * One per role, created at first boot from the deployment's environment
 * (ADR-043). `username` is the credential — `admin`, `editor`, `hr`,
 * `business_dev` — and `email` is a profile field the holder sets themselves,
 * used to address the notifications their role receives.
 */
export interface IUser {
  _id: Types.ObjectId;
  /** The login identifier. Lowercase, unique, usually the role name. */
  username: string;
  name: string;
  /**
   * Where this role's notifications go. Null until the holder sets it, which
   * they do from the dashboard — it is not a credential and not required.
   */
  email?: string | null;
  /** Null while an invitation is pending. */
  passwordHash: string | null;
  passwordHistory?: string[];
  /** Only on accounts invited before ADR-161 that never chose a password. */
  invitePending?: boolean;
  /** Set by a one-time password; cleared when they choose their own (ADR-161). */
  mustChangePassword?: boolean;
  twoFactorEnabled?: boolean;
  /** Encrypted TOTP secret (ADR-080). */
  totpSecret?: string | null;
  totpPendingSecret?: string | null;
  /** The last time step accepted, so a code cannot be replayed. */
  totpLastStep?: number;
  backupCodes?: { hash: string; usedAt?: Date | null }[];
  devicesRevokedAt?: Date | null;
  deactivatedAt?: Date | null;
  /** A built-in or custom role key (ADR-079); exactly one (ADR-131). */
  role: string;
  /**
   * Exactly what this account may do, when the IT manager picked it (ADR-148).
   * Absent or null: the role's permissions.
   */
  permissions?: Permission[] | null;
  /** The People profile this account belongs to, if any. */
  person?: Types.ObjectId | null;
  isActive: boolean;
  lastLoginAt?: Date | null;
  /**
   * When the password last changed.
   *
   * An access token issued before this moment is refused, so revoking the
   * refresh chain is not the only thing a password change accomplishes — the
   * bearer token already in an attacker's hands stops working too.
   */
  credentialsChangedAt?: Date | null;
  /** Reset on success; drives the lockout. */
  failedLoginCount: number;
  lockedUntil?: Date | null;
  /** Bell and email per kind of alert; absent on accounts saved before ADR-081. */
  notificationPreferences?: Partial<INotificationPreferences>;
  createdAt: Date;
  updatedAt: Date;
}

/** A user as the API returns it: the stored account plus its effective permissions. */
export type UserWithPermissions = Omit<IUser, 'permissions'> & {
  permissions: Permission[];
  /** Whether `permissions` is the account's own pick rather than the role's. */
  permissionsCustomised: boolean;
};
