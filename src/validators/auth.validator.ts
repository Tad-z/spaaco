import { z } from 'zod';
import { objectIdRef, pagination } from './common.validator.js';
import { permissions, roleKey } from './role.validator.js';

/** At least 12 characters (ADR-080); the history rule is the service's. */
const password = z.string().min(12, 'must be at least 12 characters').max(200);

const email = z.string().trim().toLowerCase().email().max(254);

/** Accounts sign in by username, or by email where they have one. */
const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(40)
  .regex(/^[a-z][a-z0-9._-]*$/, 'must be a username, not an email address');

const exactlyOne =
  (a: string, b: string) =>
  (value: Record<string, unknown>): boolean =>
    (value[a] !== undefined) !== (value[b] !== undefined);

export const loginBody = z
  .object({
    email: email.optional(),
    username: username.optional(),
    password: z.string().min(1).max(200),
    keepSignedIn: z.boolean().optional(),
  })
  .strict()
  .refine(exactlyOne('email', 'username'), {
    message: 'send exactly one of email and username',
    path: ['email'],
  });

export const loginVerifyBody = z
  .object({
    challengeToken: z.string().min(1).max(200),
    code: z
      .string()
      .regex(/^\d{6}$/, 'must be 6 digits')
      .optional(),
    backupCode: z.string().trim().min(8).max(20).optional(),
  })
  .strict()
  .refine(exactlyOne('code', 'backupCode'), {
    message: 'send exactly one of code and backupCode',
    path: ['code'],
  });

export const tokenPasswordBody = z.object({ token: z.string().min(1).max(200), password }).strict();

export const forgotPasswordBody = z.object({ email }).strict();

export const linkCheckBody = z.object({ token: z.string().min(1).max(200) }).strict();

export const passwordConfirmBody = z.object({ password: z.string().min(1).max(200) }).strict();

export const twoFactorEnableBody = z
  .object({ code: z.string().regex(/^\d{6}$/, 'must be 6 digits') })
  .strict();

/**
 * What the holder of an account may change about themselves. Not their role
 * and not their activation: an account that could grant itself a role would
 * make the permission table decorative.
 */
export const profileUpdateBody = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    email: email.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'at least one field is required',
  });

export const passwordChangeBody = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: password,
});

/** A new account with a one-time password (ADR-161). */
export const createUserBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    username,
    role: roleKey,
    temporaryPassword: password,
    email: email.nullable().optional(),
    person: objectIdRef.optional(),
    // The IT manager's pick of what this person may use (ADR-148).
    permissions: permissions.nullable().optional(),
  })
  .strict();

/** At least one field: an empty PATCH is a mistake, not a no-op. */
export const updateUserBody = z
  .object({
    name: z.string().trim().min(2).max(120),
    person: objectIdRef,
    permissions: permissions.nullable(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'at least one field is required' });

export const temporaryPasswordBody = z.object({ temporaryPassword: password }).strict();

export const roleChangeBody = z
  .object({ role: roleKey, note: z.string().trim().max(500).nullable().optional() })
  .strict();

export const deactivateBody = z.object({ reassignTo: objectIdRef.optional() }).strict();

export const listAuditQuery = pagination.extend({
  action: z.string().trim().max(80).optional(),
  actor: z
    .string()
    .regex(/^[0-9a-f]{24}$/i)
    .optional(),
});

export const listActivityQuery = pagination.extend({
  actor: z
    .string()
    .regex(/^[0-9a-f]{24}$/i)
    .optional(),
  entity: z.string().trim().min(1).max(80).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export type LoginBody = z.infer<typeof loginBody>;
export type CreateUserBody = z.infer<typeof createUserBody>;
export type UpdateUserBody = z.infer<typeof updateUserBody>;
