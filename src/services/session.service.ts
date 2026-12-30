import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';
import { RefreshToken, User } from '../models/index.js';
import { config } from '../config/env.js';
import { AUTH } from '../config/constants.js';
import { UnauthenticatedError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { randomToken, sha256 } from '../helpers/hash.helper.js';
import type { IUser } from '../interfaces/user.interface.js';

/**
 * Sessions: a short-lived access token plus a rotating refresh token.
 *
 * Refresh tokens rotate, and replaying a revoked one revokes the whole chain —
 * the standard detection for a stolen token, since the thief and the real user
 * cannot both keep using it. "Keep me signed in" (ADR-080) makes the chain
 * last 30 days; otherwise 12 hours, and the cookie ends with the browser.
 */

export interface AccessTokenClaims {
  sub: string;
  role: string;
  /** Issued-at in milliseconds, for the password-change check (ADR-165). */
  iatMs: number;
}

export interface SessionTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  /** Whether the refresh cookie outlives the browser session. */
  persistent: boolean;
}

/** Seconds, parsed from the configured access-token lifetime. */
function accessTokenSeconds(): number {
  const match = /^(\d+)([smhd])$/.exec(config.JWT_ACCESS_TTL);
  if (!match?.[1] || !match[2]) return 900;

  const unit = { s: 1, m: 60, h: 3600, d: 86_400 }[match[2]] ?? 60;
  return Number(match[1]) * unit;
}

function signAccessToken(user: Pick<IUser, '_id' | 'role'>): string {
  const claims: AccessTokenClaims = {
    sub: user._id.toString(),
    role: user.role,
    iatMs: Date.now(),
  };
  return jwt.sign(claims, config.JWT_ACCESS_SECRET, { expiresIn: accessTokenSeconds() });
}

const lifetimeMs = (persistent: boolean): number =>
  persistent ? AUTH.keepSignedInDays * 86_400_000 : AUTH.sessionHours * 3_600_000;

export async function issueSession(
  user: Pick<IUser, '_id' | 'role'>,
  persistent: boolean
): Promise<SessionTokens & { tokenId: Types.ObjectId }> {
  const refreshToken = randomToken();
  const refreshExpiresAt = new Date(Date.now() + lifetimeMs(persistent));

  const created = await RefreshToken.create({
    user: user._id,
    tokenHash: sha256(refreshToken),
    expiresAt: refreshExpiresAt,
    persistent,
  });

  return {
    accessToken: signAccessToken(user),
    expiresIn: accessTokenSeconds(),
    refreshToken,
    refreshExpiresAt,
    persistent,
    tokenId: created._id,
  };
}

/** Revoke every token in a chain, forwards from the one presented. */
async function revokeChain(tokenId: Types.ObjectId): Promise<void> {
  const seen = new Set<string>();
  let current: Types.ObjectId | null = tokenId;

  while (current !== null && !seen.has(current.toString())) {
    seen.add(current.toString());
    const doc: { replacedBy?: Types.ObjectId | null } | null = await RefreshToken.findOneAndUpdate(
      { _id: current },
      { revokedAt: new Date() }
    ).lean<{ replacedBy?: Types.ObjectId | null } | null>();

    current = doc?.replacedBy ?? null;
  }
}

/**
 * Rotate a refresh token.
 *
 * The revocation *is* the claim, in one atomic update, so two simultaneous
 * presentations of the same token cannot both pass: exactly one wins, and the
 * other is treated as the replay it probably is.
 */
export async function rotate(presented: string): Promise<{ user: IUser; tokens: SessionTokens }> {
  const tokenHash = sha256(presented);

  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null },
    { revokedAt: new Date() },
    { new: false }
  ).lean<{
    _id: Types.ObjectId;
    user: Types.ObjectId;
    expiresAt: Date;
    persistent?: boolean;
  } | null>();

  if (!claimed) {
    const known = await RefreshToken.findOne({ tokenHash }).select('_id user').lean<{
      _id: Types.ObjectId;
      user: Types.ObjectId;
    } | null>();

    if (known) {
      logger.warn({ userId: known.user.toString() }, 'refresh token reuse detected');
      await revokeChain(known._id);
    }

    throw new UnauthenticatedError('Session expired');
  }

  if (claimed.expiresAt < new Date()) throw new UnauthenticatedError('Session expired');

  const user = await User.findById(claimed.user).lean<IUser | null>();
  if (!user?.isActive) throw new UnauthenticatedError('Session expired');

  const { tokenId, ...tokens } = await issueSession(user, claimed.persistent === true);
  await RefreshToken.updateOne({ _id: claimed._id }, { replacedBy: tokenId });

  return { user, tokens };
}

export async function logout(presented: string | undefined): Promise<void> {
  if (presented === undefined) return;
  await RefreshToken.updateOne({ tokenHash: sha256(presented) }, { revokedAt: new Date() });
}

export const revokeAllSessions = async (userId: Types.ObjectId): Promise<void> => {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() });
};
