import { describe, expect, it } from 'vitest';
import { overlap, wordsOf } from '../../../src/helpers/similarity.helper.js';

describe('similarity helper (ADR-094)', () => {
  it('finds a similar title despite punctuation and small words', () => {
    const live = wordsOf(
      'Double Allocation of Land, Conflicting Titles and the Doctrine of Priority'
    );
    const draft = wordsOf('Double Allocation of Land and Conflicting Titles in Lagos');

    expect(overlap(live, draft)).toBeGreaterThanOrEqual(0.5);
    expect(overlap(live, wordsOf('Data protection registration exemptions'))).toBe(0);
  });
});
