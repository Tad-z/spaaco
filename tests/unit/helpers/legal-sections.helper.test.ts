import { describe, expect, it } from 'vitest';
import {
  numberLegalSections,
  renderLegalSections,
} from '../../../src/helpers/legal-sections.helper.js';
import type { LegalSection } from '../../../src/types/api.js';

const sections: LegalSection[] = [
  {
    id: 'a',
    heading: 'General Provisions',
    blocks: [
      { type: 'paragraph', html: 'Read with clause {{ref:b2}}.' },
      {
        type: 'clause',
        id: 'b1',
        heading: 'Entire Agreement',
        blocks: [{ type: 'paragraph', html: 'One.' }],
      },
      { type: 'clause', id: 'b2', heading: null, blocks: [{ type: 'bullets', items: ['x'] }] },
    ],
  },
  {
    id: 'g',
    heading: 'Terms & Definitions',
    blocks: [
      {
        type: 'table',
        columns: ['Term', 'Definition'],
        rows: [['Consent', 'A <em>freely</em> given…']],
      },
    ],
  },
];

describe('legal sections', () => {
  it('numbers clauses within their section and resolves references to them', () => {
    const [first] = numberLegalSections(sections);

    expect(first?.blocks.map((b) => ('number' in b ? b.number : b.type))).toEqual([
      'paragraph',
      '1.1',
      '1.2',
    ]);
    expect(first?.blocks[0]).toEqual({
      type: 'paragraph',
      html: 'Read with clause <a href="#clause-1-2">1.2</a>.',
    });
  });

  it('renders headings, headed and untitled clauses and tables as the body HTML', () => {
    expect(renderLegalSections(sections)).toBe(
      '<h2 id="section-1">1. General Provisions</h2>' +
        '<p>Read with clause <a href="#clause-1-2">1.2</a>.</p>' +
        '<h3 id="clause-1-1">1.1 Entire Agreement</h3><p>One.</p>' +
        '<p id="clause-1-2">1.2</p><ul><li>x</li></ul>\n' +
        '<h2 id="section-2">2. Terms &amp; Definitions</h2>' +
        '<table><thead><tr><th>Term</th><th>Definition</th></tr></thead>' +
        '<tbody><tr><th>Consent</th><td>A <em>freely</em> given…</td></tr></tbody></table>'
    );
  });
});
