import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Types } from 'mongoose';
import { UnauthenticatedError } from '../core/errors.js';
import { getUserById, resolvePermissions } from '../services/auth.service.js';
import { bearerToken, verifyAccessToken } from './auth.middleware.js';
import { namedHandler } from '../helpers/named-handler.helper.js';
import type { Permission } from '../constants/permissions.js';

/**
 * Admin gatekeeping: deny by default.
 *
 * `requireAuth` verifies the token *and* reloads the user, so deactivating an
 * account or changing its roles takes effect immediately rather than when the
 * current access token happens to expire.
 *
 * Permissions are resolved here too, from the user's roles as they are now,
 * so a role change or a custom role's edit applies on the next request
 * (ADR-079). `requirePermission` then reads them.
 */

export interface AuthenticatedUser {
  readonly id: Types.ObjectId;
  readonly roles: readonly string[];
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
        // Two-step verification is required for every admin account
        // (ADR-080). Sessions are only issued after the second step, so this
        // is a backstop against a token minted any other way.
        if (!user?.isActive || user.twoFactorEnabled !== true) {
          next(new UnauthenticatedError());
          return;
        }

        // A token issued before the password last changed is dead, whatever
        // its expiry says. Otherwise a password changed *because* of a
        // compromise left the attacker's bearer token working for the rest of
        // its fifteen minutes — against the whole admin API, including reading
        // enquiries and minting CV links.
        if (issuedBefore(claims.iat, user.credentialsChangedAt)) {
          next(new UnauthenticatedError());
          return;
        }

        return resolvePermissions(user.roles).then((permissions) => {
          req.user = {
            id: user._id,
            roles: user.roles,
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
 * Whether a token predates the moment its user's credentials changed.
 *
 * `iat` is in whole seconds, so a token issued in the same second as the
 * change is treated as older — erring towards refusing a token that might be
 * valid rather than accepting one that might not be.
 *
 * Exported because preview needs the same rule: a password changed because of
 * a compromise must end the compromise for drafts as well as for the admin
 * API, and having two copies of this check is how one of them gets forgotten.
 */
export function issuedBefore(iat: number | undefined, changedAt: Date | null | undefined): boolean {
  if (changedAt === null || changedAt === undefined) return false;
  if (iat === undefined) return true;

  return iat * 1000 <= changedAt.getTime();
}
