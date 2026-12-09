import { describe, expect, it } from 'vitest';
import {
  normaliseRedirectPath,
  normaliseRedirectTarget,
} from '../../../src/helpers/redirect-path.helper.js';

describe('normaliseRedirectPath', () => {
  it.each([
    ['/Our-Team/', '/our-team'],
    ['/our-team?ref=x#top', '/our-team'],
    ['https://spaajibade.com/wp-content//uploads/a.PDF', '/wp-content/uploads/a.pdf'],
    ['/', '/'],
  ])('%s becomes %s', (input, expected) => {
    expect(normaliseRedirectPath(input)).toBe(expected);
  });

  it.each(['our-team', '//evil.example/x', 'javascript:alert(1)', '/has space'])(
    'refuses %s',
    (input) => {
      expect(normaliseRedirectPath(input)).toBeNull();
    }
  );
});

describe('normaliseRedirectTarget', () => {
  it('keeps an anchor on a site path and an external URL as given', () => {
    expect(normaliseRedirectTarget('/About/#story')).toBe('/about#story');
    expect(normaliseRedirectTarget('https://example.com/Report')).toBe(
      'https://example.com/Report'
    );
    expect(normaliseRedirectTarget('mailto:a@b.c')).toBeNull();
  });
});
