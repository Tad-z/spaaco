import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/env.js';
import { ForbiddenError } from '../core/errors.js';

const isLocalhost = (origin: string): boolean => {
  try {
    const { hostname } = new URL(origin);
    return hostname === 'localhost' || hostname === '127.0.0.1';
  } catch {
    return false;
  }
};

/**
 * Guards the cookie-only auth routes (refresh, logout) once CORS is open to
 * any origin and the refresh cookie is `SameSite=None` (ADR-145). Without it,
 * any site an admin visits could call refresh and read a fresh access token.
 * No Origin header means a same-origin or non-browser caller, so it passes.
 */
export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (
    origin === undefined ||
    (config.ADMIN_ALLOW_LOCALHOST && isLocalhost(origin)) ||
    origin === new URL(config.ADMIN_DASHBOARD_URL).origin
  ) {
    next();
    return;
  }
  next(new ForbiddenError('This site may not use the admin sign-in.'));
}
