import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Types } from 'mongoose';
import { PasswordChangeRequiredError, UnauthenticatedError } from '../core/errors.js';
import { getUserById, resolvePermissions } from '../services/auth.service.js';
import { bearerToken, verifyAccessToken } from './auth.middleware.js';
import type { AccessTokenClaims } from './auth.middleware.js';
import { namedHandler } from '../helpers/named-handler.helper.js';
import type { Permission } from '../constants/permissions.js';

/**
 * Admin gatekeeping: deny by default.
 *
 * `requireAuth` verifies the token *and* reloads the user, so deactivating an
 * account or changing its role takes effect immediately rather than when the
 * current access token happens to expire.
 *
 * Permissions are resolved here too, from the user's role as it is now,
 * so a role change or a custom role's edit applies on the next request
 * (ADR-079). `requirePermission` then reads them.
 */

export interface AuthenticatedUser {
  readonly id: Types.ObjectId;
  readonly role: string;
  readonly permissions: ReadonlySet<Permission>;
  /** The People profile the account is linked to, for "own" checks. */
  readonly person: Types.ObjectId | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function requireAuth(): RequestHandler {
  const handler: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    const token = bearerToken(req);
    if (token === undefined) {
      next(new UnauthenticatedError());
      return;
    }

    const claims = verifyAccessToken(token);
    if (!claims || !Types.ObjectId.isValid(claims.sub)) {
      next(new UnauthenticatedError());
      return;
    }

    // Reload rather than trusting the token's claims: a token issued five
    // minutes ago must not keep working for an account disabled since.
    getUserById(new Types.ObjectId(claims.sub))
      .then((user) => {
        if (!user?.isActive) {
          next(new UnauthenticatedError());
          return;
        }

        // A token issued before the password last changed is dead, whatever
        // its expiry says. Otherwise a password changed *because* of a
        // compromise left the attacker's bearer token working for the rest of
        // its fifteen minutes — against the whole admin API, including reading
        // enquiries and minting CV links.
        if (issuedBefore(claims, user.credentialsChangedAt)) {
          next(new UnauthenticatedError());
          return;
        }

        // A one-time password opens only "choose your own" (ADR-161).
        if (user.mustChangePassword === true && !allowedBeforePasswordChange(req)) {
          next(new PasswordChangeRequiredError());
          return;
        }

        return resolvePermissions(user).then((permissions) => {
          req.user = {
            id: user._id,
            role: user.role,
            permissions: new Set(permissions),
            person: user.person ?? null,
          };
          next();
        });
      })
      .catch(next);
  };

  // Named so the route inventory can see the guard; see namedHandler.
  return namedHandler('requireAuth', handler);
}

/**
 * What an account holding a one-time password may still call: who am I, and
 * changing the password. Refresh and logout carry no `requireAuth`.
 */
function allowedBeforePasswordChange(req: Request): boolean {
  const path = (req.originalUrl.split('?')[0] ?? '').replace(/\/$/, '');
  return (
    (req.method === 'GET' && path.endsWith('/admin/auth/me')) ||
    (req.method === 'POST' && path.endsWith('/admin/auth/password'))
  );
}

/**
 * Whether a token predates the moment its user's credentials changed.
 *
 * Tokens carry `iatMs`, so the comparison is to the millisecond (ADR-165). A
 * token without it has only `iat`, in whole seconds, and one issued in the
 * same second as the change is treated as older: erring towards refusing a
 * token that might be valid rather than accepting one that might not be.
 *
 * Exported because preview needs the same rule: a password changed because of
 * a compromise must end the compromise for drafts as well as for the admin
 * API, and having two copies of this check is how one of them gets forgotten.
 */
export function issuedBefore(
  claims: Pick<AccessTokenClaims, 'iat' | 'iatMs'>,
  changedAt: Date | null | undefined
): boolean {
  if (changedAt === null || changedAt === undefined) return false;
  if (typeof claims.iatMs === 'number') return claims.iatMs < changedAt.getTime();
  if (claims.iat === undefined) return true;

  return claims.iat * 1000 <= changedAt.getTime();
}
