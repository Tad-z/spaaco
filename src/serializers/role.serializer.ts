import type { Role } from '../types/api.js';
import type { Permission } from '../constants/permissions.js';

export interface RoleSource {
  readonly key: string;
  readonly name: string;
  readonly builtIn: boolean;
  readonly permissions: readonly Permission[];
  readonly userCount: number;
}

export const toRole = (role: RoleSource): Role => ({
  key: role.key,
  name: role.name,
  builtIn: role.builtIn,
  permissions: [...role.permissions],
  userCount: role.userCount,
});
