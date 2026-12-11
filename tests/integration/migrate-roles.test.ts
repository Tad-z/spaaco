import { describe, expect, it } from 'vitest';
import { setupTestDb } from '../support/setup-db.js';
import { createTestUser } from '../support/auth.js';
import { migrateRoles } from '../../scripts/migrate-roles.js';
import { User } from '../../src/models/index.js';

/**
 * ADR-079's migration from the four ADR-043 roles to the design's six, and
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
    const already = await createTestUser({ role: 'reviewer' });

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
      'comms_editor',
      'hr',
      'intake',
      'super_admin',
    ]);
    expect(after.every((user) => user?.roles === undefined)).toBe(true);
    expect((await User.findById(already.user._id).lean())?.role).toBe('reviewer');
    expect(first.updated).toBe(5);
    expect(second.updated).toBe(0);
  });
});
