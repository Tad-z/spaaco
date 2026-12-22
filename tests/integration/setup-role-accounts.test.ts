import { describe, expect, it } from 'vitest';
import { setupTestDb } from '../support/setup-db.js';
import { createTestUser } from '../support/auth.js';
import { setupRoleAccounts } from '../../scripts/setup-role-accounts.js';
import { User } from '../../src/models/index.js';

/** The four role accounts with one-time passwords (ADR-161). */

setupTestDb();

const passwords = {
  ADMIN_TEMP_PASSWORD: 'admin-one-time-pass',
  BUSINESS_DEV_TEMP_PASSWORD: 'bdm-one-time-pass',
  HR_TEMP_PASSWORD: 'hr-one-time-password',
};

describe('setupRoleAccounts', () => {
  it('renames editor, creates what is missing, skips an unset password and is idempotent', async () => {
    await createTestUser({ username: 'editor', role: 'comms_editor' });
    await createTestUser({ username: 'hr', role: 'hr' });

    const first = await setupRoleAccounts(passwords);
    const second = await setupRoleAccounts(passwords);

    expect(first).toEqual({
      created: ['admin'],
      renamed: ['editor → business_dev'],
      reset: [],
      skipped: ['coo (COO_TEMP_PASSWORD is unset or short)'],
    });
    expect(second.created).toEqual([]);
    expect(second.renamed).toEqual([]);
    const admin = await User.findOne({ username: 'admin' }).lean();
    expect(admin).toMatchObject({ role: 'super_admin', mustChangePassword: true });
    expect((await User.findOne({ username: 'business_dev' }).lean())?.role).toBe('business_dev');
    expect((await User.findOne({ username: 'hr' }).lean())?.mustChangePassword).toBe(false);
  });

  it('resets one account to its one-time password', async () => {
    await createTestUser({ username: 'hr', role: 'hr' });

    const result = await setupRoleAccounts(passwords, 'hr');

    expect(result.reset).toEqual(['hr']);
    expect((await User.findOne({ username: 'hr' }).lean())?.mustChangePassword).toBe(true);
  });
});
