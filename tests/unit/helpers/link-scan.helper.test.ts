import { describe, expect, it } from 'vitest';
import {
  findLinks,
  isWordPressLink,
  ownPagePath,
  replaceLink,
} from '../../../src/helpers/link-scan.helper.js';

/** Finding and swapping links in stored records (ADR-097). */

describe('findLinks', () => {
  it('finds addresses in rich text and plain fields, with their paths', () => {
    const doc = {
      _id: 'x',
      body: '<p>See <a href="/wp-content/uploads/a.pdf">this</a> and https://example.com/report.</p>',
      sections: [{ link: { url: 'https://example.com/b' } }],
      legacy: { url: 'https://old.example/post' },
    };

    expect(findLinks(doc)).toEqual([
      { url: '/wp-content/uploads/a.pdf', field: 'body' },
      { url: 'https://example.com/report', field: 'body' },
      { url: 'https://example.com/b', field: 'sections.0.link.url' },
    ]);
  });

  it('reads an absolute old-site address as one link', () => {
    expect(findLinks({ body: 'https://spaajibade.com/wp-content/a.pdf' })).toEqual([
      { url: 'https://spaajibade.com/wp-content/a.pdf', field: 'body' },
    ]);
  });
});

describe('replaceLink', () => {
  it('swaps the whole address only, and reports the fields it changed', () => {
    const doc = {
      title: 'Kept',
      body: '<a href="/wp-content/a.pdf">x</a> https://old.site/wp-content/a.pdf /wp-content/a.pdf2',
    };

    const { changed } = replaceLink(doc, '/wp-content/a.pdf', 'https://cdn.example/a.pdf');

    expect(changed).toEqual({
      body: '<a href="https://cdn.example/a.pdf">x</a> https://old.site/wp-content/a.pdf /wp-content/a.pdf2',
    });
  });
});

describe('isWordPressLink (ADR-158)', () => {
  it('counts only the firm’s own old uploads', () => {
    expect(isWordPressLink('/wp-content/uploads/a.pdf')).toBe(true);
    expect(isWordPressLink('https://spaajibade.com/wp-content/a.pdf')).toBe(true);
    expect(isWordPressLink('http://www.spaajibade.com/wp-content/a.pdf')).toBe(true);
    expect(isWordPressLink('https://other.example/wp-content/a.pdf')).toBe(false);
    expect(isWordPressLink('https://spaajibade.com.evil.example/wp-content/a.pdf')).toBe(false);
  });
});

describe('ownPagePath (ADR-164)', () => {
  it('gives the page a link on our own site points at, and nothing for files or other sites', () => {
    expect(ownPagePath('/insights/a-post?ref=1#top')).toBe('/insights/a-post');
    expect(ownPagePath('https://www.spaajibade.com/resources/old/')).toBe('/resources/old/');
    expect(ownPagePath('/wp-content/uploads/a.pdf')).toBeNull();
    expect(ownPagePath('/files/brochure.pdf')).toBeNull();
    expect(ownPagePath('https://spaajibade.com.evil.example/about')).toBeNull();
    expect(ownPagePath('//cdn.example/about')).toBeNull();
  });
});
