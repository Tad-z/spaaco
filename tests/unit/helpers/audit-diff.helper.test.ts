import { describe, expect, it } from 'vitest';
import { changedFields, fieldChanges } from '../../../src/helpers/audit-diff.helper.js';

describe('fieldChanges (ADR-149)', () => {
  it('keeps old and new values of changed fields only, and never a secret', () => {
    const before = { name: 'Ada', role: 'hr', passwordHash: 'old', menu: { items: [1] } };
    const after = { name: 'Ada', role: 'coo', passwordHash: 'new', menu: { items: [1, 2] } };

    expect(fieldChanges(before, after)).toEqual([
      { field: 'role', before: 'hr', after: 'coo' },
      { field: 'passwordHash', before: null, after: null },
      { field: 'menu', before: { items: [1] }, after: { items: [1, 2] } },
    ]);
  });

  it('treats a missing field and null as the same', () => {
    expect(changedFields({ a: null }, {}, ['a'])).toEqual([]);
  });
});
