import { z } from 'zod';
import { PERMISSIONS, ROLE_KEY_PATTERN } from '../constants/permissions.js';

/** A built-in or custom role key (ADR-079). */
export const roleKey = z.string().trim().regex(ROLE_KEY_PATTERN, 'must be a role key');

export const permissions = z
  .array(z.enum(PERMISSIONS.values))
  .max(PERMISSIONS.values.length)
  .refine((list) => new Set(list).size === list.length, { message: 'must not repeat' });

export const roleKeyParams = z.object({ key: roleKey });

export const createRoleBody = z
  .object({ name: z.string().trim().min(2).max(60), permissions })
  .strict();

export const updateRoleBody = createRoleBody
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'at least one field is required' });

export type CreateRoleBody = z.infer<typeof createRoleBody>;
export type UpdateRoleBody = z.infer<typeof updateRoleBody>;
