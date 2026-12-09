/**
 * Signs an operator script in through both steps (ADR-080).
 *
 * The second step needs a code: set `ADMIN_TOTP_CODE` to the six digits the
 * authenticator shows, or `ADMIN_TOTP_SECRET` to the account's base32 secret
 * so the script can compute one. Neither is ever logged.
 */
import { totpCode, totpStep } from '../src/helpers/totp.helper.js';

interface LoginData {
  readonly accessToken?: string;
  readonly challengeToken?: string;
}

async function post(url: string, body: Record<string, unknown>): Promise<LoginData> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    // The limiter allows five attempts per fifteen minutes, so say so rather
    // than letting somebody retry their way into a lockout.
    throw new Error(
      `Sign-in failed with ${String(response.status)}. Check the password and code; ` +
        'there are five attempts per fifteen minutes.'
    );
  }
  return ((await response.json()) as { data?: LoginData }).data ?? {};
}

function secondFactor(): string {
  const code = process.env.ADMIN_TOTP_CODE;
  if (code !== undefined && code !== '') return code;

  const secret = process.env.ADMIN_TOTP_SECRET;
  if (secret !== undefined && secret !== '') return totpCode(secret, totpStep(Date.now()));

  throw new Error('Set ADMIN_TOTP_CODE (or ADMIN_TOTP_SECRET) for the two-step sign-in.');
}

/** Returns an access token. `apiBase` ends in `/api/v1`. */
export async function adminLogin(
  apiBase: string,
  username: string,
  password: string
): Promise<string> {
  const first = await post(`${apiBase}/admin/auth/login`, { username, password });
  if (typeof first.accessToken === 'string') return first.accessToken;
  if (typeof first.challengeToken !== 'string') throw new Error('Login response had no challenge.');

  const second = await post(`${apiBase}/admin/auth/login/verify`, {
    challengeToken: first.challengeToken,
    code: secondFactor(),
  });
  if (typeof second.accessToken !== 'string')
    throw new Error('Login response had no access token.');
  return second.accessToken;
}
