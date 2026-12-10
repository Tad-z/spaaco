/**
 * Finding and replacing links in stored content, for the broken-links report
 * (ADR-097).
 *
 * Content holds links in many shapes: an `href` inside rich text, a link
 * field's `url`, a plain string. Rather than know every schema, these walk a
 * record's strings and look for addresses in them, so a new field is covered
 * the day it is added.
 */

/** Top-level fields that are not content: ids, timestamps, and import provenance. */
const SKIPPED_KEYS = new Set(['_id', '__v', 'createdAt', 'updatedAt', 'slug', 'legacy']);

/** An http(s) URL, or a site path into the old WordPress uploads folder. */
const LINK = /https?:\/\/[^\s"'<>()]+|(?<![\w/])\/wp-content\/[^\s"'<>()]+/gi;

/** Punctuation that ends a sentence rather than the address. */
const TRAILING = /[.,;:!?]+$/;

export interface FoundLink {
  readonly url: string;
  /** Dotted path of the string holding it, e.g. `sections.2.body`. */
  readonly field: string;
}

export const isWordPressLink = (url: string): boolean => /\/wp-content\//i.test(url);

/** Every link in a value, with the field it sits in, in document order. */
export function findLinks(value: unknown, path = ''): FoundLink[] {
  if (typeof value === 'string') {
    return [...value.matchAll(LINK)]
      .map((match) => match[0].replace(TRAILING, ''))
      .filter((url) => url.length > 0)
      .map((url) => ({ url, field: path }));
  }

  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findLinks(item, path === '' ? String(index) : `${path}.${String(index)}`)
    );
  }

  if (isPlainObject(value)) {
    return Object.entries(value)
      .filter(([key]) => path !== '' || !SKIPPED_KEYS.has(key))
      .flatMap(([key, item]) => findLinks(item, path === '' ? key : `${path}.${key}`));
  }

  return [];
}

/**
 * `value` with every occurrence of `from` in its strings swapped for `to`,
 * and the top-level keys that changed. Ids, dates and other non-plain values
 * are returned as they are.
 */
export function replaceLink(
  value: Record<string, unknown>,
  from: string,
  to: string
): { changed: Record<string, unknown> } {
  const changed: Record<string, unknown> = {};
  const pattern = occurrences(from);

  for (const [key, item] of Object.entries(value)) {
    if (SKIPPED_KEYS.has(key)) continue;
    const next = replaceIn(item, pattern, to);
    if (next !== item) changed[key] = next;
  }

  return { changed };
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `from` where it is a whole address: a path is not matched inside a longer
 * URL (`/wp-content/a.pdf` inside `https://old.site/wp-content/a.pdf`), and
 * neither is matched as the start of a longer address.
 */
function occurrences(from: string): RegExp {
  const before = from.startsWith('/') ? '(?<![\\w/.:-])' : '';
  return new RegExp(
    `${before}${escapeRegex(from)}(?=$|[\\s"'<>()]|[.,;:!?](?:$|[\\s"'<>()]))`,
    'g'
  );
}

/** The same value, or a new one when something inside it changed. */
function replaceIn(value: unknown, pattern: RegExp, to: string): unknown {
  if (typeof value === 'string') {
    // A function, so a `$` in the new address is never read as a back-reference.
    const next = value.replace(pattern, () => to);
    return next === value ? value : next;
  }

  if (Array.isArray(value)) {
    const next = value.map((item) => replaceIn(item, pattern, to));
    return next.some((item, index) => item !== value[index]) ? next : value;
  }

  if (isPlainObject(value)) {
    let dirty = false;
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      next[key] = replaceIn(item, pattern, to);
      if (next[key] !== item) dirty = true;
    }
    return dirty ? next : value;
  }

  return value;
}

/** A literal object, not an ObjectId, Date or Buffer, which hold no links. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}
