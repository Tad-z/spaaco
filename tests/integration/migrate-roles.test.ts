import { describe, expect, it } from 'vitest';
import { setupTestDb } from '../support/setup-db.js';
import { createTestUser } from '../support/auth.js';
import { migrateRoles } from '../../scripts/migrate-roles.js';
import { User } from '../../src/models/index.js';

/** ADR-079's migration from the four ADR-043 roles to the design's six. */

setupTestDb();

describe('migrateRoles', () => {
  it('maps every legacy role and is idempotent', async () => {
    const legacy = await Promise.all(
      ['admin', 'editor', 'hr', 'business_dev'].map((role) => createTestUser({ roles: [role] }))
    );
    const already = await createTestUser({ roles: ['reviewer'] });

    const first = await migrateRoles();
    const second = await migrateRoles();

    const roles = await Promise.all(
      legacy.map(async ({ user }) => (await User.findById(user._id).lean())?.roles)
    );
    expect(roles).toEqual([['super_admin'], ['comms_editor'], ['hr'], ['intake']]);
    expect((await User.findById(already.user._id).lean())?.roles).toEqual(['reviewer']);
    // hr keeps its name, so only three accounts needed a change.
    expect(first.updated).toBe(3);
    expect(second.updated).toBe(0);
  });
});
