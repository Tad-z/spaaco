import type {
  LegalBlock,
  LegalClauseBlock,
  LegalSection,
  NumberedLegalSection,
} from '../types/api.js';

/**
 * Legal page sections (ADR-089): numbering, cross-references and the HTML
 * `body` built from them.
 *
 * A section's number is its place in the page and a clause's its place among
 * the clauses of its section, so nothing stored carries a number: add, remove
 * or move a section and the numbers, the contents list and every
 * cross-reference follow. A cross-reference is `{{ref:ID}}` inside inline
 * HTML, naming a section or clause by its stable id.
 */

export const LEGAL_REF = /\{\{ref:([a-z0-9]{1,24})\}\}/g;

interface Target {
  readonly number: string;
  readonly anchor: string;
}

/** The ids each cross-reference in a piece of inline HTML names. */
export const refsIn = (html: string): string[] =>
  [...html.matchAll(LEGAL_REF)].map((match) => match[1] ?? '');

/** Every section and clause id in the page with its number, in page order. */
export function legalTargets(sections: readonly LegalSection[]): Map<string, Target> {
  const targets = new Map<string, Target>();

  sections.forEach((section, index) => {
    const number = String(index + 1);
    targets.set(section.id, { number, anchor: `section-${number}` });

    let clause = 0;
    for (const block of section.blocks) {
      if (block.type !== 'clause') continue;
      clause += 1;
      targets.set(block.id, {
        number: `${number}.${String(clause)}`,
        anchor: `clause-${number}-${String(clause)}`,
      });
    }
  });

  return targets;
}

/** All inline HTML in a block, for checking its references. */
export function inlineHtmlOf(block: LegalBlock | LegalClauseBlock): string[] {
  switch (block.type) {
    case 'paragraph':
      return [block.html];
    case 'bullets':
      return block.items;
    case 'table':
      return block.rows.flat();
    default:
      return block.blocks.flatMap(inlineHtmlOf);
  }
}

const escapeText = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Cross-references written as linked numbers; one naming nothing is left as written. */
const resolve = (html: string, targets: Map<string, Target>): string =>
  html.replace(LEGAL_REF, (token, id: string) => {
    const target = targets.get(id);
    return target === undefined ? token : `<a href="#${target.anchor}">${target.number}</a>`;
  });

type InlineBlock = LegalClauseBlock | Extract<LegalBlock, { type: 'table' }>;

/** A paragraph, bullets or table with its cross-references resolved. */
function resolveBlock<B extends InlineBlock>(block: B, targets: Map<string, Target>): B {
  if (block.type === 'paragraph') return { ...block, html: resolve(block.html, targets) };
  if (block.type === 'bullets') {
    return { ...block, items: block.items.map((item) => resolve(item, targets)) };
  }
  return { ...block, rows: block.rows.map((row) => row.map((cell) => resolve(cell, targets))) };
}

/** The public sections: numbered, with anchors and references resolved. */
export function numberLegalSections(sections: readonly LegalSection[]): NumberedLegalSection[] {
  const targets = legalTargets(sections);

  return sections.map((section) => {
    const own = targets.get(section.id);
    return {
      id: section.id,
      number: own?.number ?? '',
      anchor: own?.anchor ?? '',
      heading: section.heading,
      blocks: section.blocks.map((block) => {
        if (block.type !== 'clause') return resolveBlock(block, targets);
        const clause = targets.get(block.id);
        return {
          type: 'clause' as const,
          id: block.id,
          number: clause?.number ?? '',
          anchor: clause?.anchor ?? '',
          heading: block.heading,
          blocks: block.blocks.map((inner) => resolveBlock(inner, targets)),
        };
      }),
    };
  });
}

type NumberedBlock = NumberedLegalSection['blocks'][number];

function renderBlock(block: NumberedBlock): string {
  switch (block.type) {
    case 'paragraph':
      return `<p>${block.html}</p>`;
    case 'bullets':
      return `<ul>${block.items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
    case 'table': {
      const head = block.columns.map((column) => `<th>${escapeText(column)}</th>`).join('');
      const rows = block.rows
        .map(
          (row) =>
            `<tr>${row.map((cell, i) => (i === 0 ? `<th>${cell}</th>` : `<td>${cell}</td>`)).join('')}</tr>`
        )
        .join('');
      return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
    }
    default: {
      // "14.1 Entire Agreement" is a heading; an untitled clause puts its
      // number at the start of its first paragraph, as "3.1 Everything…".
      if (block.heading !== null) {
        return (
          `<h3 id="${block.anchor}">${block.number} ${escapeText(block.heading)}</h3>` +
          block.blocks.map(renderBlock).join('')
        );
      }
      const [first, ...rest] = block.blocks;
      const opening =
        first?.type === 'paragraph'
          ? `<p id="${block.anchor}">${block.number} ${first.html}</p>`
          : `<p id="${block.anchor}">${block.number}</p>${first === undefined ? '' : renderBlock(first)}`;
      return opening + rest.map(renderBlock).join('');
    }
  }
}

/** The page as HTML, for `body`: what the site showed before sections existed. */
export function renderLegalSections(sections: readonly LegalSection[]): string {
  return numberLegalSections(sections)
    .map(
      (section) =>
        `<h2 id="${section.anchor}">${section.number}. ${escapeText(section.heading)}</h2>` +
        section.blocks.map(renderBlock).join('')
    )
    .join('\n');
}

/** References written as the plain numbers they show on their own page. */
const asNumbers = (html: string, targets: Map<string, Target>): string =>
  html.replace(LEGAL_REF, (token, id: string) => targets.get(id)?.number ?? token);

function withPlainRefs<B extends InlineBlock>(block: B, targets: Map<string, Target>): B {
  if (block.type === 'paragraph') return { ...block, html: asNumbers(block.html, targets) };
  if (block.type === 'bullets') {
    return { ...block, items: block.items.map((item) => asNumbers(item, targets)) };
  }
  return { ...block, rows: block.rows.map((row) => row.map((cell) => asNumbers(cell, targets))) };
}

/**
 * A section's blocks to copy into another page (L5, ADR-137): references
 * become plain numbers, since what they name is not on the new page, and
 * clauses lose their ids so the new page gives them its own. Null when the
 * page has no section with that id.
 */
export function copySectionBlocks(
  sections: readonly LegalSection[],
  sectionId: string
): Record<string, unknown>[] | null {
  const source = sections.find((section) => section.id === sectionId);
  if (source === undefined) return null;
  const targets = legalTargets(sections);

  return source.blocks.map((block) => {
    if (block.type !== 'clause') return withPlainRefs(block, targets);
    const { id: _id, ...clause } = block;
    return { ...clause, blocks: clause.blocks.map((inner) => withPlainRefs(inner, targets)) };
  });
}
