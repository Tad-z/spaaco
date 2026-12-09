import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateBackupCodes,
  normalizeBackupCode,
  otpauthUrl,
  totpCode,
  totpStep,
  verifyTotp,
} from '../../../src/helpers/totp.helper.js';

/** RFC 6238 appendix B's SHA-1 seed, "12345678901234567890", in base32. */
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('totp helper', () => {
  it('round-trips base32', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 7, 8]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  });

  it.each([
    { seconds: 59, code: '287082' },
    { seconds: 1111111109, code: '081804' },
    { seconds: 2000000000, code: '279037' },
  ])('matches the RFC 6238 vector at T=$seconds', ({ seconds, code }) => {
    expect(totpCode(RFC_SECRET, totpStep(seconds * 1000))).toBe(code);
  });

  it('accepts one step either side and nothing further', () => {
    const now = 1111111109 * 1000;
    const step = totpStep(now);

    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', now)).toBeNull();
  });

  it('builds an otpauth URL an authenticator can scan', () => {
    const url = otpauthUrl('SPA Ajibade Admin', 'ada@spaajibade.com', RFC_SECRET);
    expect(url).toMatch(/^otpauth:\/\/totp\/SPA%20Ajibade%20Admin%3Aada%40spaajibade\.com\?/);
    expect(url).toContain(`secret=${RFC_SECRET}`);
  });

  it('makes ten distinct backup codes in the design format', () => {
    const codes = generateBackupCodes(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
    expect(normalizeBackupCode('7kq2 9xwd')).toBe('7KQ29XWD');
  });
});
