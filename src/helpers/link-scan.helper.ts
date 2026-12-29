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

/** A site path in a rich-text `href`, as the link picker stores it (ADR-164). */
const HREF_PATH = /href=["'](\/(?!\/)[^"'\s<>]*)["']/gi;

/** A field holding nothing but a site path, such as a menu item's `href`. */
const PATH_VALUE = /^\/(?!\/)[\w\-./#?=&%]*$/;
const LINK_FIELD = /(?:^|\.)(?:href|url|link|path)$/i;

/** Punctuation that ends a sentence rather than the address. */
const TRAILING = /[.,;:!?]+$/;

export interface FoundLink {
  readonly url: string;
  /** Dotted path of the string holding it, e.g. `sections.2.body`. */
  readonly field: string;
}

/**
 * A link into the firm's own old WordPress uploads (ADR-158): a site path, or
 * an address on spaajibade.com. Another site's `/wp-content/` is not ours.
 */
const OWN_WORDPRESS = /^(?:https?:\/\/(?:www\.)?spaajibade\.com)?\/wp-content\//i;

export const isWordPressLink = (url: string): boolean => OWN_WORDPRESS.test(url);

const OWN_SITE = /^(?:https?:\/\/(?:www\.)?spaajibade\.com)?(\/(?!\/)[^\s"'<>]*)?$/i;

/**
 * The path of a link to one of the site's own pages (ADR-164): a site path,
 * or an address on spaajibade.com, but not an old upload and not a file.
 */
export function ownPagePath(url: string): string | null {
  if (isWordPressLink(url)) return null;
  const match = OWN_SITE.exec(url.trim());
  if (!match) return null;
  const path = (match[1] ?? '/').split(/[?#]/)[0] ?? '/';
  const last = path.replace(/\/+$/, '').split('/').pop() ?? '';
  return /\.[a-z0-9]{2,5}$/i.test(last) ? null : path;
}

/** Every link in a value, with the field it sits in, in document order. */
export function findLinks(value: unknown, path = ''): FoundLink[] {
  if (typeof value === 'string') {
    const urls = [...value.matchAll(LINK)]
      .map((match) => match[0].replace(TRAILING, ''))
      .filter((url) => url.length > 0);
    for (const match of value.matchAll(HREF_PATH)) {
      const url = match[1] ?? '';
      if (url !== '' && !urls.includes(url)) urls.push(url);
    }
    const whole = value.trim();
    if (LINK_FIELD.test(path) && PATH_VALUE.test(whole) && !urls.includes(whole)) urls.push(whole);
    return urls.map((url) => ({ url, field: path }));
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
  const pattern = occurrences(from);
  // A function, so a `$` in the new address is never read as a back-reference.
  return changedKeys(value, (text) => text.replace(pattern, () => to));
}

/**
 * `value` with the link to `url` taken out (D4 "Remove the link", ADR-135): a
 * field holding only the address is cleared to null, an anchor to it in rich
 * text keeps its words and loses the link, and the address anywhere else is
 * dropped.
 */
export function removeLink(
  value: Record<string, unknown>,
  url: string
): { changed: Record<string, unknown> } {
  const pattern = occurrences(url);
  const anchor = new RegExp(
    `<a\\b[^>]*href=["']${escapeRegex(url)}["'][^>]*>([\\s\\S]*?)</a>`,
    'gi'
  );
  return changedKeys(value, (text) =>
    text.trim() === url
      ? null
      : text.replace(anchor, (_match, words: string) => words).replace(pattern, '')
  );
}

/** The top-level keys whose strings `edit` changed, with their new values. */
function changedKeys(
  value: Record<string, unknown>,
  edit: (text: string) => string | null
): { changed: Record<string, unknown> } {
  const changed: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SKIPPED_KEYS.has(key)) continue;
    const next = editIn(item, edit);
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
function editIn(value: unknown, edit: (text: string) => string | null): unknown {
  if (typeof value === 'string') {
    const next = edit(value);
    return next === value ? value : next;
  }

  if (Array.isArray(value)) {
    const next = value.map((item) => editIn(item, edit));
    return next.some((item, index) => item !== value[index]) ? next : value;
  }

  if (isPlainObject(value)) {
    let dirty = false;
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      next[key] = editIn(item, edit);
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
