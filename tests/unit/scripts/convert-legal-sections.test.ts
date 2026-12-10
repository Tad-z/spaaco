import { describe, expect, it } from 'vitest';
import { htmlToLegalSections } from '../../../scripts/convert-legal-sections.js';

/** The shapes found in the live Terms of Use and Privacy Policy HTML. */
const html = `<!-- title: Terms -->
<h2>1. About</h2>
<p>Restrictions are set out in clause 2.</p>
<h2>2. Legal Information</h2>
2.1<p>General information only.</p>
2.2<p>Report issues that:</p>
<ul><li>are <strong>real</strong>;</li>
<li>are kept confidential.</li></ul>
<h2>3. General Provisions</h2>
<h3>3.1 Entire Agreement</h3>
<p>The entire agreement. Clause 2.2 applies.</p>
<h2>4. Glossary</h2>
<table><thead><tr><th>Term</th><th>Definition</th></tr></thead>
<tbody><tr><th>Consent</th><td>A person&#x27;s wishes.</td></tr></tbody></table>`;

describe('htmlToLegalSections', () => {
  it('reads sections, clauses, bullets and tables, and links clause references', () => {
    const { sections, warnings, references } = htmlToLegalSections(html);

    expect(warnings).toEqual([]);
    expect(references).toBe(2);
    expect(sections.map((s) => s.heading)).toEqual([
      'About',
      'Legal Information',
      'General Provisions',
      'Glossary',
    ]);
    expect(sections[0]?.blocks).toEqual([
      { type: 'paragraph', html: 'Restrictions are set out in clause {{ref:s2}}.' },
    ]);
    expect(sections[1]?.blocks).toEqual([
      {
        type: 'clause',
        id: 's2c1',
        heading: null,
        blocks: [{ type: 'paragraph', html: 'General information only.' }],
      },
      {
        type: 'clause',
        id: 's2c2',
        heading: null,
        blocks: [
          { type: 'paragraph', html: 'Report issues that:' },
          { type: 'bullets', items: ['are <strong>real</strong>;', 'are kept confidential.'] },
        ],
      },
    ]);
    expect(sections[2]?.blocks[0]).toMatchObject({
      heading: 'Entire Agreement',
      blocks: [{ type: 'paragraph', html: 'The entire agreement. Clause {{ref:s2c2}} applies.' }],
    });
    expect(sections[3]?.blocks).toEqual([
      {
        type: 'table',
        columns: ['Term', 'Definition'],
        rows: [['Consent', 'A person&#x27;s wishes.']],
      },
    ]);
  });
});
