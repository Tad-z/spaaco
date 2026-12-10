import type { AdminCollection } from '../constants/content-collections.js';

/**
 * Paths as redirects store and look them up (ADR-083).
 *
 * One normal form for every old link, so `/Our-Team/`, `/our-team?ref=x` and
 * `https://spaajibade.com/our-team` all find the same redirect: the path only,
 * lowercase, single slashes, no trailing slash except the root.
 */

const MAX_PATH = 2048;

/** The path part of `input`, normalised; null when it is not a usable path. */
export function normaliseRedirectPath(input: string): string | null {
  let value = input.trim();

  if (/^https?:\/\//i.test(value)) {
    try {
      value = new URL(value).pathname;
    } catch {
      return null;
    }
  }

  value = value.split(/[?#]/)[0] ?? '';
  if (!value.startsWith('/') || value.startsWith('//') || /\s/.test(value)) return null;

  const path = value.replace(/\/{2,}/g, '/').toLowerCase();
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path;

  return trimmed.length > MAX_PATH ? null : trimmed || '/';
}

/** True for an absolute http(s) URL: an external target, stored as given. */
export const isExternalTarget = (value: string): boolean => {
  if (!/^https?:\/\//i.test(value.trim())) return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * A redirect's destination: an http(s) URL as given, or a site path in normal
 * form keeping its query or fragment (`/about#story`). Null when it is neither.
 */
export function normaliseRedirectTarget(input: string): string | null {
  const value = input.trim();
  if (isExternalTarget(value)) return value.length > MAX_PATH ? null : value;
  if (!value.startsWith('/')) return null;

  const suffixAt = value.search(/[?#]/);
  const path = normaliseRedirectPath(suffixAt === -1 ? value : value.slice(0, suffixAt));
  if (path === null) return null;

  return suffixAt === -1 ? path : `${path}${value.slice(suffixAt)}`;
}

/**
 * Where each renameable collection lives on the public site. Jobs are served
 * by id today (`/jobs/{id}`), but the careers pages may use the slug, so a
 * renamed job keeps its old address too.
 */
export const PUBLIC_PATH_PREFIX: Partial<Record<AdminCollection, string>> = {
  'practice-areas': '/practice-areas',
  people: '/people',
  insights: '/insights',
  jobs: '/careers',
  // Custom pages live at the top level (ADR-103).
  'custom-pages': '',
  stories: '/responsible-business',
};

export function publicPathFor(collection: AdminCollection, slug: string): string | null {
  const prefix = PUBLIC_PATH_PREFIX[collection];
  return prefix === undefined ? null : `${prefix}/${slug}`;
}
