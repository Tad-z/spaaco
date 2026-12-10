import { describe, expect, it } from 'vitest';
import { setupTestDb } from '../support/setup-db.js';
import { makeInsightDoc } from '../support/factories.js';
import { Insight, Story } from '../../src/models/index.js';
import { moveCsrInsights } from '../../scripts/move-csr-insights.js';

/** The A5 deploy step (ADR-124): dry run by default, idempotent when applied. */

setupTestDb();

describe('move-csr-insights', () => {
  it('moves pro bono posts and the Lagos Food Bank draft, once', async () => {
    await Insight.create([
      makeInsightDoc({
        title: 'Team Titans sponsorship',
        categories: ['pro_bono'],
        status: 'published',
      }),
      makeInsightDoc({ title: 'Lagos Food Bank outreach' }),
      makeInsightDoc({ title: 'Tax update' }),
    ]);

    const dry = await moveCsrInsights(false);
    expect(dry.moved).toHaveLength(2);
    expect(await Story.countDocuments()).toBe(0);

    await moveCsrInsights(true);
    const stories = await Story.find().select('title status').lean();
    expect(stories.map((story) => [story.title, story.status]).sort()).toEqual([
      ['Lagos Food Bank outreach', 'draft'],
      ['Team Titans sponsorship', 'published'],
    ]);

    const again = await moveCsrInsights(true);
    expect(again.moved).toEqual([]);
    expect(again.skipped).toHaveLength(2);
  });
});
