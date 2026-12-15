import { Router } from 'express';
import {
  acceptInviteHandler,
  changePasswordHandler,
  checkLinkHandler,
  enableTwoFactorHandler,
  forgotPasswordHandler,
  loginHandler,
  loginVerifyHandler,
  logoutHandler,
  meHandler,
  refreshHandler,
  regenerateBackupCodesHandler,
  resetPasswordHandler,
  setupTwoFactorHandler,
  updateProfileHandler,
} from '../../controllers/admin/auth.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { loginLimiter } from '../../middlewares/rate-limit.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { requireTrustedOrigin } from '../../middlewares/trusted-origin.middleware.js';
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

const signedIn = requireAuth();

export const adminAuthRoutes: Router = Router();

// Attached per route, not with a path-less `use`: this router shares the
// `/admin` mount with the others, so a blanket `use` would touch them all.
const open = [noStore, loginLimiter] as const;

adminAuthRoutes.post('/auth/login', ...open, validate({ body: loginBody }), loginHandler);
adminAuthRoutes.post(
  '/auth/login/verify',
  ...open,
  validate({ body: loginVerifyBody }),
  loginVerifyHandler
);
adminAuthRoutes.post('/auth/refresh', ...open, requireTrustedOrigin, refreshHandler);
adminAuthRoutes.post('/auth/logout', noStore, requireTrustedOrigin, logoutHandler);

// Emailed links (ADR-080): rate limited like sign-in, since each is a guess
// at a token or an address.
adminAuthRoutes.post(
  '/auth/invitations/accept',
  ...open,
  validate({ body: tokenPasswordBody }),
  acceptInviteHandler
);
adminAuthRoutes.post(
  '/auth/password/forgot',
  ...open,
  validate({ body: forgotPasswordBody }),
  forgotPasswordHandler
);
adminAuthRoutes.post(
  '/auth/password/reset',
  ...open,
  validate({ body: tokenPasswordBody }),
  resetPasswordHandler
);
adminAuthRoutes.post(
  '/auth/links/check',
  ...open,
  validate({ body: linkCheckBody }),
  checkLinkHandler
);

adminAuthRoutes.get('/auth/me', noStore, signedIn, meHandler);

// Your own display name and email. Roles and activation are not here: an
// account that could grant itself a role would make the table decorative.
adminAuthRoutes.patch(
  '/auth/me',
  noStore,
  signedIn,
  validate({ body: profileUpdateBody }),
  updateProfileHandler
);
adminAuthRoutes.post(
  '/auth/password',
  noStore,
  signedIn,
  validate({ body: passwordChangeBody }),
  changePasswordHandler
);
adminAuthRoutes.post(
  '/auth/two-factor/setup',
  noStore,
  signedIn,
  validate({ body: passwordConfirmBody }),
  setupTwoFactorHandler
);
adminAuthRoutes.post(
  '/auth/two-factor/enable',
  noStore,
  signedIn,
  validate({ body: twoFactorEnableBody }),
  enableTwoFactorHandler
);
adminAuthRoutes.post(
  '/auth/two-factor/backup-codes',
  noStore,
  signedIn,
  validate({ body: passwordConfirmBody }),
  regenerateBackupCodesHandler
);
