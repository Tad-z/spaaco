import { describe, expect, it } from 'vitest';
import { summariseChange } from '../../../src/helpers/version-summary.helper.js';

describe('summariseChange (ADR-136)', () => {
  const before = {
    revision: 3,
    hero: { title: 'Who We Are', intro: 'Old intro.' },
    stats: [1, 2],
    whyChooseUs: { title: 'Why' },
    story: 'Old',
  };

  it('labels the first publish', () => {
    expect(summariseChange(null, before)).toBe('First published');
  });

  it('names the one field that changed inside one section', () => {
    const after = { ...before, revision: 4, hero: { ...before.hero, intro: 'New intro.' } };

    expect(summariseChange(before, after)).toBe('Hero intro changed');
  });

  it('names each section that changed, and counts the rest past three', () => {
    const two = { ...before, stats: [1], whyChooseUs: { title: 'Why us' } };
    const four = { ...two, hero: { title: 'New', intro: 'New' }, story: 'New' };

    expect(summariseChange(before, two)).toBe('Stats and why choose us changed');
    expect(summariseChange(before, four)).toBe('Hero, stats and 2 more changed');
  });

  it('is null when only bookkeeping changed', () => {
    expect(summariseChange(before, { ...before, revision: 9 })).toBeNull();
  });
});
