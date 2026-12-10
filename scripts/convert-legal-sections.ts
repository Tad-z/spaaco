#!/usr/bin/env tsx
/**
 * One-off: turn a legal page's HTML `body` into numbered sections (ADR-089).
 *
 * The live Terms of Use and Privacy Policy were pasted in as HTML. This reads
 * that HTML back into the structured shape the dashboard edits: each `<h2>`
 * starts a section, a leading "3.1" or an `<h3>14.1 …</h3>` starts a clause,
 * `<ul>` becomes bullets and `<table>` a table. "clause 7" and "Clause 3" in
 * the text become cross-references when that section or clause exists, so
 * they follow any later renumbering.
 *
 * **Dry run by default**: it prints the outline and changes nothing.
 *
 *   # offline, from a saved copy of the HTML
 *   npx tsx scripts/convert-legal-sections.ts --file terms.html
 *
 *   # against the API: read each page, show the outline
 *   ADMIN_PASSWORD=… ADMIN_TOTP_CODE=123456 API_URL=https://… \
 *     npx tsx scripts/convert-legal-sections.ts [--key terms]
 *
 *   # save the sections as a draft (a live page stays as it is until published)
 *   … --apply
 *
 * Over HTTP rather than to the database, like `publish-all.ts`, so the write is
 * validated, versioned and cached exactly as an editor's would be. Publishing
 * the draft is left to the firm's approver in the dashboard. A page that
 * already has sections is skipped.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeHTML } from 'entities';
import { adminLogin } from './admin-login.js';

type Json = Record<string, unknown>;

interface Clause {
  type: 'clause';
  id: string;
  heading: string | null;
  blocks: Json[];
}

interface Section {
  id: string;
  heading: string;
  blocks: Json[];
}

export interface Conversion {
  readonly sections: Section[];
  /** Text the converter could not place; check it by hand. */
  readonly warnings: string[];
  readonly references: number;
}

const BLOCK = /<(h2|h3|p|ul|ol|table)\b[^>]*>([\s\S]*?)<\/\1>/gi;

const plain = (html: string): string =>
  decodeHTML(html.replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

const cells = (html: string, tag: string): string[] =>
  [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) =>
    (m[1] ?? '').trim()
  );

function table(inner: string): Json {
  const head = /<thead\b[^>]*>([\s\S]*?)<\/thead>/i.exec(inner)?.[1] ?? '';
  const body = /<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i.exec(inner)?.[1] ?? inner;
  const rows = cells(body, 'tr').map((row) =>
    [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => (m[1] ?? '').trim())
  );
  return { type: 'table', columns: cells(head, 'th').map(plain), rows };
}

/** "clause 7", "Clause 3", "section 4.2" → a reference, when the target exists. */
function linkReferences(sections: Section[]): number {
  const ids = new Map<string, string>();
  for (const section of sections) {
    ids.set(section.id.slice(1), section.id);
    for (const block of section.blocks) {
      if (block.type === 'clause') {
        const [, s, c] = /^s(\d+)c(\d+)$/.exec(String(block.id)) ?? [];
        if (s !== undefined && c !== undefined) ids.set(`${s}.${c}`, String(block.id));
      }
    }
  }

  let count = 0;
  const link = (html: string): string =>
    html.replace(
      /\b(clauses?|sections?)\s+(\d+(?:\.\d+)?)\b/gi,
      (whole, word: string, n: string) => {
        const id = ids.get(n);
        if (id === undefined) return whole;
        count += 1;
        return `${word} {{ref:${id}}}`;
      }
    );

  const visit = (blocks: Json[]): void => {
    for (const block of blocks) {
      if (block.type === 'paragraph') block.html = link(String(block.html));
      if (block.type === 'bullets') block.items = (block.items as string[]).map(link);
      if (block.type === 'clause') visit(block.blocks as Json[]);
    }
  };
  for (const section of sections) visit(section.blocks);
  return count;
}

/** The HTML of one legal page as sections, with stable ids `s3` and `s3c1`. */
export function htmlToLegalSections(html: string): Conversion {
  const source = html.replace(/<!--[\s\S]*?-->/g, '');
  const sections: Section[] = [];
  const warnings: string[] = [];
  let section: Section | null = null;
  let clause: Clause | null = null;
  let pendingNumber: string | null = null;

  const openClause = (heading: string | null): void => {
    if (section === null) return;
    const count = section.blocks.filter((b) => b.type === 'clause').length + 1;
    clause = { type: 'clause', id: `${section.id}c${String(count)}`, heading, blocks: [] };
    section.blocks.push(clause as unknown as Json);
  };

  const add = (block: Json): void => {
    if (clause !== null) clause.blocks.push(block);
    else if (section !== null) section.blocks.push(block);
    else {
      const text = typeof block.html === 'string' ? plain(block.html) : 'a list';
      warnings.push(`before the first heading: ${text}`);
    }
  };

  let last = 0;
  for (const match of source.matchAll(BLOCK)) {
    const loose = plain(source.slice(last, match.index));
    last = match.index + match[0].length;
    const tag = (match[1] ?? '').toLowerCase();
    const inner = (match[2] ?? '').trim();

    if (/^\d+\.\d+$/.test(loose)) pendingNumber = loose;
    else if (loose !== '') warnings.push(`loose text: ${loose}`);

    if (tag === 'h2') {
      const heading = plain(inner).replace(/^\d+\.\s*/, '');
      section = { id: `s${String(sections.length + 1)}`, heading, blocks: [] };
      sections.push(section);
      clause = null;
      pendingNumber = null;
    } else if (tag === 'h3') {
      openClause(plain(inner).replace(/^\d+\.\d+\s*/, '') || null);
    } else if (tag === 'p') {
      if (inner === '') continue;
      // "3.1" either before the paragraph or at its start opens a clause.
      const leading = /^(\d+\.\d+)\s+/.exec(inner);
      if (pendingNumber !== null || leading !== null) {
        openClause(null);
        pendingNumber = null;
      }
      add({ type: 'paragraph', html: leading === null ? inner : inner.slice(leading[0].length) });
    } else if (tag === 'ul' || tag === 'ol') {
      add({ type: 'bullets', items: cells(inner, 'li') });
    } else {
      // A table belongs to the section, never inside a clause.
      if (section === null) warnings.push('a table before the first heading');
      else section.blocks.push(table(inner));
    }
  }

  const tail = plain(source.slice(last));
  if (tail !== '') warnings.push(`loose text: ${tail}`);

  return { sections, warnings, references: linkReferences(sections) };
}

function outline(conversion: Conversion): string {
  const kinds = (blocks: Json[]): string =>
    [...new Set(blocks.map((b) => String(b.type)))].join(', ') || 'empty';
  const lines = conversion.sections.map((section, i) => {
    const clauses = section.blocks.filter((b) => b.type === 'clause').length;
    const detail = clauses > 0 ? `${String(clauses)} clauses` : kinds(section.blocks);
    return `  ${String(i + 1)}. ${section.heading} (${detail})`;
  });
  return [
    ...lines,
    `  ${String(conversion.sections.length)} sections, ${String(conversion.references)} cross-references`,
    ...conversion.warnings.map((w) => `  ! ${w}`),
  ].join('\n');
}

// --- running it ---

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
};

async function viaApi(apply: boolean): Promise<void> {
  const base = `${(process.env.API_URL ?? 'http://localhost:3000').replace(/\/+$/, '')}/api/v1`;
  const password = process.env.ADMIN_PASSWORD;
  if (password === undefined || password === '') throw new Error('Set ADMIN_PASSWORD.');
  const token = await adminLogin(base, process.env.ADMIN_USERNAME ?? 'admin', password);
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const key = arg('--key');
  for (const k of key === undefined ? ['terms', 'privacy'] : [key]) {
    const read = await fetch(`${base}/admin/legal/${k}`, { headers });
    if (!read.ok) throw new Error(`Reading ${k} failed with ${String(read.status)}.`);
    const page = ((await read.json()) as { data: Json }).data;

    if (Array.isArray(page.sections) && page.sections.length > 0) {
      console.log(`${k}: already in sections, skipped`);
      continue;
    }
    const conversion = htmlToLegalSections(String(page.body));
    console.log(`${k}: ${String(page.title)}\n${outline(conversion)}`);
    if (!apply) continue;

    const saved = await fetch(`${base}/admin/legal/${k}`, {
      method: 'PUT',
      headers: { ...headers, 'If-Match': String(page.revision) },
      body: JSON.stringify({
        status: page.status,
        title: page.title,
        noindex: page.noindex,
        sections: conversion.sections,
      }),
    });
    if (!saved.ok) {
      throw new Error(`Saving ${k} failed with ${String(saved.status)}: ${await saved.text()}`);
    }
    console.log(
      `${k}: saved${page.status === 'published' ? ' as a draft; publish it to go live' : ''}`
    );
  }
  if (!apply) console.log('\nDry run: nothing was saved. Add --apply to save.');
}

async function main(): Promise<void> {
  const file = arg('--file');
  if (file !== undefined) {
    console.log(outline(htmlToLegalSections(readFileSync(file, 'utf8'))));
    if (process.argv.includes('--json')) {
      console.log(
        JSON.stringify(htmlToLegalSections(readFileSync(file, 'utf8')).sections, null, 2)
      );
    }
    return;
  }
  await viaApi(process.argv.includes('--apply'));
}

const isMain =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
