import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ForbiddenError, UnauthenticatedError } from '../core/errors.js';
import { namedHandler } from '../helpers/named-handler.helper.js';
import type { Permission } from '../constants/permissions.js';
import type { AuthenticatedUser } from './require-auth.middleware.js';

/**
 * Permission checks, applied after `requireAuth` (ADR-079).
 *
 * Deny by default: an admin route with no permission guard fails the route
 * inventory in roles.test.ts. Routes name permissions, never roles, so a
 * custom role works wherever its permissions do.
 */

const has = (user: AuthenticatedUser, permission: Permission): boolean =>
  user.permissions.has(permission);

/** Passes when the user holds **any** of the listed permissions. */
export function requirePermission(...anyOf: readonly Permission[]): RequestHandler {
  const handler: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;

    if (!user) {
      // requireAuth should have run first; reaching here is a wiring mistake.
      next(new UnauthenticatedError());
      return;
    }

    next(anyOf.some((permission) => has(user, permission)) ? undefined : new ForbiddenError());
  };

  // Named so the route inventory can see the guard; see namedHandler.
  return namedHandler('requirePermission', handler);
}

/**
 * For routes every signed-in account may use, scoped to the caller by the
 * service (their own notifications and preferences). Stated explicitly so the
 * route inventory can tell "anyone signed in" from "forgot the guard".
 */
export function allowSignedIn(): RequestHandler {
  const handler: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    next(req.user ? undefined : new UnauthenticatedError());
  };
  return namedHandler('allowSignedIn', handler);
}

/**
 * What a content route does, which decides the permission per collection.
 * `edit` covers PATCH and discarding your own draft; `publish` covers
 * publish, unpublish and cancelling a schedule.
 */
export type ContentAction = 'read' | 'create' | 'edit' | 'publish' | 'delete' | 'reorder';

type Decision = boolean | 'own';

/** The content half of the permission table, per collection and action. */
function decide(user: AuthenticatedUser, collection: string, action: ContentAction): Decision {
  switch (collection) {
    case 'jobs':
      return has(user, 'careers');

    case 'people':
      if (has(user, 'edit_any_profile')) return true;
      if (!has(user, 'edit_own_profile')) return false;
      // Your own profile: read the list to find it, save drafts of it. Going
      // live is someone else's call.
      if (action === 'read') return true;
      return action === 'edit' ? 'own' : false;

    // Insights are content like any other: no review flow (ADR-147).
    default:
      return has(user, action === 'publish' ? 'publish_pages' : 'edit_pages');
  }
}

/** Is `:id` the user's own profile? Only `people` decides 'own'. */
function isOwn(user: AuthenticatedUser, id: unknown): boolean {
  // A malformed id is the validator's 400, not a 403.
  if (typeof id !== 'string' || !/^[0-9a-f]{24}$/i.test(id)) return true;
  return user.person?.toHexString() === id.toLowerCase();
}

/**
 * The guard for `/admin/content/:collection/...`, where the permission depends
 * on the collection and, for profiles, on whose item it is. Routes outside that
 * path name their collection (`/admin/insights/:id/submit`).
 */
export function requireContentPermission(
  action: ContentAction,
  fixedCollection?: string
): RequestHandler {
  const handler: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      next(new UnauthenticatedError());
      return;
    }

    const collection = fixedCollection ?? String(req.params.collection);
    const decision = decide(user, collection, action);

    if (decision !== 'own') {
      next(decision ? undefined : new ForbiddenError());
      return;
    }

    next(
      isOwn(user, req.params.id) ? undefined : new ForbiddenError('You can only change your own')
    );
  };

  return namedHandler('requireContentPermission', handler);
}

/** The page `careers` also opens: HR edits and publishes the Careers page only (ADR-147). */
const CAREERS_PAGE = 'careers';

/**
 * The guard for `/admin/pages/:key/...`: `edit_pages` to read and save,
 * `publish_pages` to publish, schedule, discard or restore. The Careers page
 * also opens with `careers`.
 */
export function requirePagePermission(action: 'edit' | 'publish'): RequestHandler {
  const handler: RequestHandler = (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      next(new UnauthenticatedError());
      return;
    }

    const allowed =
      has(user, action === 'publish' ? 'publish_pages' : 'edit_pages') ||
      (req.params.key === CAREERS_PAGE && has(user, 'careers'));
    next(allowed ? undefined : new ForbiddenError());
  };

  return namedHandler('requirePagePermission', handler);
}
