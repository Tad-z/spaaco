import { describe, expect, it } from 'vitest';
import { setupTestDb } from '../support/setup-db.js';
import { makeInsightDoc } from '../support/factories.js';
import { loadLegacyRedirects } from '../../scripts/load-legacy-redirects.js';
import { baselineVersions } from '../../scripts/baseline-versions.js';
import { Insight, Redirect, Version } from '../../src/models/index.js';

/** The old site's addresses and a starting version for imported content (ADR-164). */

setupTestDb();

describe('loadLegacyRedirects', () => {
  it('adds the import list and linked old post addresses once, never over a real page', async () => {
    const slug = 'arbitration-in-nigeria-a-practical-guide-for-foreign-investors';
    await Insight.create(makeInsightDoc({ title: 'Guide', slug, status: 'published' }));
    await Insight.create(
      makeInsightDoc({
        title: 'Linker',
        slug: 'linker',
        status: 'published',
        body: `<a href="https://www.spaajibade.com/resources/${slug}-2/">x</a> <a href="/${slug}/">y</a>`,
      })
    );
    await Redirect.create({ from: '/kept', to: '/people' });
    const entries = [
      { source: '/2019/05/01/old-post/', destination: `/insights/${slug}`, permanent: true },
      { source: '/about', destination: '/people' },
      { source: '/kept', destination: '/insights' },
    ];

    expect(await loadLegacyRedirects(entries, false)).toMatchObject({
      fromImport: 1,
      fromContent: 2,
    });
    expect(await Redirect.countDocuments()).toBe(1);

    await loadLegacyRedirects(entries, true);
    expect(await loadLegacyRedirects(entries, true)).toMatchObject({
      fromImport: 0,
      fromContent: 0,
    });

    const stored = await Redirect.find().sort({ from: 1 }).select('from to').lean();
    expect(stored.map(({ from, to }) => ({ from, to }))).toEqual([
      { from: '/2019/05/01/old-post', to: `/insights/${slug}` },
      { from: `/${slug}`, to: `/insights/${slug}` },
      { from: '/kept', to: '/people' },
      { from: `/resources/${slug}-2`, to: `/insights/${slug}` },
    ]);
  });
});

describe('baselineVersions', () => {
  it('records one dated starting version for each published item without history', async () => {
    const publishedAt = new Date('2021-03-01T00:00:00Z');
    const post = await Insight.create(
      makeInsightDoc({ title: 'Imported', status: 'published', publishedAt })
    );
    await Insight.create(makeInsightDoc({ title: 'Draft', slug: 'draft', status: 'draft' }));

    expect(await baselineVersions(false)).toEqual({ added: 1 });
    expect(await baselineVersions(true)).toEqual({ added: 1 });
    expect(await baselineVersions(true)).toEqual({ added: 0 });

    const versions = await Version.find().lean();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      entity: 'insights',
      key: post._id.toHexString(),
      number: 1,
      note: 'Starting version',
      publishedAt,
    });
  });
});
