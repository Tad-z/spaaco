import type { Types } from 'mongoose';

/** What a single-use account token is for (ADR-080). */
export type AccountTokenPurpose = 'invite' | 'password_reset' | 'login_challenge';

/**
 * A single-use, expiring token: an invitation link, a reset link, or the
 * challenge between the password step and the code step of a sign-in.
 *
 * Stored as a SHA-256 hash, like refresh tokens, so a database dump yields no
 * usable link. `usedAt` is set by the atomic claim that redeems it.
 */
export interface IAccountToken {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  purpose: AccountTokenPurpose;
  tokenHash: string;
  expiresAt: Date;
  usedAt?: Date | null;
  /** Wrong codes against a sign-in challenge; it is burned after five. */
  attempts: number;
  /** A sign-in challenge remembers "keep me signed in" from the password step. */
  keepSignedIn: boolean;
  createdAt: Date;
  updatedAt: Date;
}
