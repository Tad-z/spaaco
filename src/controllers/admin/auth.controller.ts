import type { CookieOptions, Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import { AUTH } from '../../config/constants.js';
import { config } from '../../config/env.js';
import {
  changePassword,
  getMe,
  login,
  refresh,
  updateProfile,
  verifyLogin,
} from '../../services/auth.service.js';
import type { SessionTokens } from '../../services/auth.service.js';
import { logout } from '../../services/session.service.js';
import {
  acceptInvite,
  checkLink,
  forgotPassword,
  resetPassword,
} from '../../services/account.service.js';
import {
  completeReenrolment,
  regenerateBackupCodes,
  startReenrolment,
} from '../../services/two-factor.service.js';
import {
  toAccountLink,
  toAdminUser,
  toLoginChallenge,
  toLoginVerifyResult,
} from '../../serializers/user.serializer.js';
import { readBody } from '../../middlewares/validate.middleware.js';
import {
  forgotPasswordBody,
  linkCheckBody,
  loginBody,
  loginVerifyBody,
  passwordChangeBody,
  passwordConfirmBody,
  profileUpdateBody,
  tokenPasswordBody,
  twoFactorEnableBody,
} from '../../validators/auth.validator.js';
import type { Types } from 'mongoose';

/**
 * Admin auth endpoints.
 *
 * The refresh token and the trusted-device token are only ever cookies:
 * httpOnly so dashboard script cannot read them, SameSite=Strict, and scoped
 * to the auth path so they are not attached to ordinary admin requests.
 */

const cookieOptions = (expires?: Date): CookieOptions => ({
  httpOnly: true,
  secure:
    config.COOKIE_CROSS_SITE || config.NODE_ENV === 'production' || config.NODE_ENV === 'staging',
  // Cross-site needs `None`; `requireTrustedOrigin` then guards refresh (ADR-145).
  sameSite: config.COOKIE_CROSS_SITE ? 'none' : 'strict',
  path: AUTH.refreshCookiePath,
  ...(expires ? { expires } : {}),
});

function setRefreshCookie(res: Response, tokens: SessionTokens): void {
  // Without "keep me signed in" the cookie ends with the browser session; the
  // server-side token expires after twelve hours either way (ADR-080).
  res.cookie(
    AUTH.refreshCookieName,
    tokens.refreshToken,
    cookieOptions(tokens.persistent ? tokens.refreshExpiresAt : undefined)
  );
}

const readCookie = (req: Request, name: string): string | undefined => {
  const value: unknown = req.cookies[name];
  return typeof value === 'string' ? value : undefined;
};

const me = (req: Request): Types.ObjectId => {
  if (!req.user) throw new UnauthenticatedError();
  return req.user.id;
};

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, loginBody);
  const result = await login({
    ...body,
    deviceToken: readCookie(req, AUTH.deviceCookieName),
  });

  if ('challenge' in result) {
    res.json({ data: toLoginChallenge(result.challenge) });
    return;
  }

  setRefreshCookie(res, result.session.tokens);
  res.json({
    data: {
      accessToken: result.session.tokens.accessToken,
      expiresIn: result.session.tokens.expiresIn,
      user: toAdminUser(result.session.user),
    },
  });
}

export async function loginVerifyHandler(req: Request, res: Response): Promise<void> {
  const result = await verifyLogin(readBody(req, loginVerifyBody));

  setRefreshCookie(res, result.tokens);
  res.cookie(
    AUTH.deviceCookieName,
    result.deviceToken,
    cookieOptions(new Date(Date.now() + AUTH.trustedDeviceDays * 86_400_000))
  );
  res.json({ data: toLoginVerifyResult(result) });
}

export async function refreshHandler(req: Request, res: Response): Promise<void> {
  const presented = readCookie(req, AUTH.refreshCookieName);
  if (presented === undefined) throw new UnauthenticatedError('Session expired');

  const { user, tokens } = await refresh(presented);

  setRefreshCookie(res, tokens);
  res.json({
    data: { accessToken: tokens.accessToken, expiresIn: tokens.expiresIn, user: toAdminUser(user) },
  });
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  await logout(readCookie(req, AUTH.refreshCookieName));

  res.clearCookie(AUTH.refreshCookieName, cookieOptions());
  res.status(204).end();
}

export async function meHandler(req: Request, res: Response): Promise<void> {
  res.json({ data: toAdminUser(await getMe(me(req))) });
}

export async function updateProfileHandler(req: Request, res: Response): Promise<void> {
  const updated = await updateProfile(me(req), readBody(req, profileUpdateBody));
  res.json({ data: toAdminUser(updated) });
}

export async function changePasswordHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, passwordChangeBody);
  await changePassword(me(req), body.currentPassword, body.newPassword);

  // Every session is gone, including this one, so drop the cookie too.
  res.clearCookie(AUTH.refreshCookieName, cookieOptions());
  res.status(204).end();
}

export async function acceptInviteHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, tokenPasswordBody);
  await acceptInvite(body.token, body.password);
  res.status(204).end();
}

export async function forgotPasswordHandler(req: Request, res: Response): Promise<void> {
  await forgotPassword(readBody(req, forgotPasswordBody).email);
  res.status(202).end();
}

export async function resetPasswordHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, tokenPasswordBody);
  await resetPassword(body.token, body.password);
  res.status(204).end();
}

export async function checkLinkHandler(req: Request, res: Response): Promise<void> {
  res.json({ data: toAccountLink(await checkLink(readBody(req, linkCheckBody).token)) });
}

export async function setupTwoFactorHandler(req: Request, res: Response): Promise<void> {
  const setup = await startReenrolment(me(req), readBody(req, passwordConfirmBody).password);
  res.json({ data: { secret: setup.secret, otpauthUrl: setup.otpauthUrl } });
}

export async function enableTwoFactorHandler(req: Request, res: Response): Promise<void> {
  const codes = await completeReenrolment(me(req), readBody(req, twoFactorEnableBody).code);
  res.json({ data: { backupCodes: codes } });
}

export async function regenerateBackupCodesHandler(req: Request, res: Response): Promise<void> {
  const codes = await regenerateBackupCodes(me(req), readBody(req, passwordConfirmBody).password);
  res.json({ data: { backupCodes: codes } });
}
