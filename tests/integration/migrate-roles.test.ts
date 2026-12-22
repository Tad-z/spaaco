import { describe, expect, it } from 'vitest';
import { setupTestDb } from '../support/setup-db.js';
import { createTestUser } from '../support/auth.js';
import { migrateRoles } from '../../scripts/migrate-roles.js';
import { User } from '../../src/models/index.js';

/**
 * The migration to ADR-147's four roles, from ADR-043's and ADR-079's, and
 * ADR-131's from a list of roles to exactly one.
 */

setupTestDb();

describe('migrateRoles', () => {
  it('maps legacy keys, keeps one role per account and is idempotent', async () => {
    const stored = [['admin'], ['editor'], ['hr'], ['business_dev'], ['author', 'super_admin']];
    const ids = await Promise.all(
      stored.map(async (roles, n) => {
        const { user } = await createTestUser({ username: `legacy${String(n)}` });
        await User.collection.updateOne(
          { _id: user._id },
          { $set: { roles }, $unset: { role: '' } }
        );
        return user._id;
      })
    );
    const sixRole = await createTestUser({ role: 'comms_editor' });
    const already = await createTestUser({ role: 'coo' });

    const first = await migrateRoles();
    const second = await migrateRoles();

    const after = await Promise.all(
      ids.map(async (id) =>
        User.collection.findOne<{ role?: string; roles?: unknown }>(
          { _id: id },
          { projection: { role: 1, roles: 1 } }
        )
      )
    );
    expect(after.map((user) => user?.role)).toEqual([
      'super_admin',
      'business_dev',
      'hr',
      'business_dev',
      'super_admin',
    ]);
    expect(after.every((user) => user?.roles === undefined)).toBe(true);
    expect((await User.findById(sixRole.user._id).lean())?.role).toBe('business_dev');
    expect((await User.findById(already.user._id).lean())?.role).toBe('coo');
    expect(first.updated).toBe(6);
    expect(second.updated).toBe(0);
  });
});
