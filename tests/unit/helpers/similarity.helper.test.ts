import { describe, expect, it } from 'vitest';
import {
  overlap,
  paragraphsOf,
  similarParagraphCount,
  wordsOf,
} from '../../../src/helpers/similarity.helper.js';

describe('similarity helper (ADR-094)', () => {
  it('finds a similar title despite punctuation and small words', () => {
    const live = wordsOf(
      'Double Allocation of Land, Conflicting Titles and the Doctrine of Priority'
    );
    const draft = wordsOf('Double Allocation of Land and Conflicting Titles in Lagos');

    expect(overlap(live, draft)).toBeGreaterThanOrEqual(0.5);
    expect(overlap(live, wordsOf('Data protection registration exemptions'))).toBe(0);
  });

  it('counts paragraphs that are almost the same, ignoring short ones', () => {
    const live = paragraphsOf(
      '<p>When two people hold title to the same land, the courts look at which grant came first.</p><p>Short.</p>'
    );
    const draft = paragraphsOf(
      '<p>When two people hold title to the same land, the courts look at which grant came first today.</p><p>Something entirely new about recent Lagos land registry reforms and their effects.</p>'
    );

    expect(live).toHaveLength(1);
    expect(similarParagraphCount(draft, live)).toBe(1);
  });
});
