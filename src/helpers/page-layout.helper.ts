import { layoutSections } from '../constants/page-sections.js';
import type { PageKey } from '../types/api.js';

/**
 * A page's section layout (ADR-078): its sections in order, each shown or
 * hidden. A page saved before layouts existed has none, which reads as every
 * section, in the order the site has always shown them, all visible. The
 * shared FAQs and closing banner come last (ADR-136).
 */

export interface LayoutItem {
  readonly section: string;
  readonly hidden: boolean;
}

export const defaultLayout = (key: PageKey): LayoutItem[] =>
  layoutSections(key).map((section) => ({ section, hidden: false }));

const isItem = (value: unknown): value is LayoutItem =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { section?: unknown }).section === 'string' &&
  typeof (value as { hidden?: unknown }).hidden === 'boolean';

/**
 * The stored layout, or the default when there is none. Items naming a
 * section the key no longer has are dropped, and sections it lacks are added
 * at the end, visible, so a page always lists exactly its sections.
 */
export function resolveLayout(key: PageKey, stored: unknown): LayoutItem[] {
  if (!Array.isArray(stored) || stored.length === 0) return defaultLayout(key);

  const known = new Set(layoutSections(key));
  const seen = new Set<string>();
  const items: LayoutItem[] = [];

  for (const item of stored) {
    if (!isItem(item) || !known.has(item.section) || seen.has(item.section)) continue;
    seen.add(item.section);
    items.push({ section: item.section, hidden: item.hidden });
  }
  for (const section of layoutSections(key)) {
    if (!seen.has(section)) items.push({ section, hidden: false });
  }
  return items;
}

/** The public `layout`: the sections shown, in order. */
export const visibleSections = (key: PageKey, stored: unknown): string[] =>
  resolveLayout(key, stored)
    .filter((item) => !item.hidden)
    .map((item) => item.section);
