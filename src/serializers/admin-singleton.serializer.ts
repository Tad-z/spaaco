import { Types } from 'mongoose';
import { toDraftState } from './draft-state.serializer.js';
import type { Expanded, PageAdmin, SettingsAdmin } from '../types/api.js';
import { MEDIA_REFS } from '../constants/media-refs.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import { resolveLayout } from '../helpers/page-layout.helper.js';
import { valuesAt } from '../helpers/path.helper.js';
import { PAGE_KEYS } from '../constants/enums.js';

/**
 * Pages and settings in their editable shape.
 *
 * Same rule as the content collections: references stay as ids, and
 * `_expanded` carries a preview of each one so the dashboard can render a
 * thumbnail or a name without a second call (ADR-014).
 */

export type StoredSingleton = Record<string, unknown>;

/**
 * The service already hands over plain values, but a serializer must be safe
 * to call with a raw document too — it is a pure function, not a stage that
 * assumes what ran before it.
 */
const plain = toPlainJson;

const asId = (value: unknown): string | undefined => {
  if (value instanceof Types.ObjectId) return value.toHexString();
  return typeof value === 'string' && value !== '' ? value : undefined;
};

/** Media paths a page document can hold, from the one registry (ADR-013). */
const PAGE_MEDIA_PATHS = MEDIA_REFS.filter((ref) => ref.model === 'Page').map((ref) => ref.path);

/**
 * The person references on a page: the attributed quote in the About story,
 * and the people picked for Home (ADR-084). Unlike media there is no registry
 * for people, because nothing is computed from it — a miss here costs a
 * missing preview, not a wrong delete.
 */
const PAGE_PERSON_PATHS = [
  'story.quotePerson',
  'leadershipSection.people',
  // Speakers in the page's library sections (ADR-103).
  'sections.speakers.person',
];

export interface ExpandTargets {
  readonly mediaIds: string[];
  readonly personIds: string[];
}

export function collectPageExpandTargets(doc: StoredSingleton): ExpandTargets {
  const mediaIds = new Set<string>();
  const personIds = new Set<string>();

  // A path may hold one id, a carousel's array of them, or reach into a list
  // of sub-documents (`hero.slides.image`).
  for (const path of PAGE_MEDIA_PATHS) {
    for (const item of valuesAt(doc, path)) {
      const id = asId(item);
      if (id !== undefined) mediaIds.add(id);
    }
  }

  for (const path of PAGE_PERSON_PATHS) {
    for (const item of valuesAt(doc, path)) {
      const id = asId(item);
      if (id !== undefined) personIds.add(id);
    }
  }

  return { mediaIds: [...mediaIds], personIds: [...personIds] };
}

const isPageKey = (value: unknown): value is (typeof PAGE_KEYS.values)[number] =>
  PAGE_KEYS.values.some((key) => key === value);

export function toAdminPage(doc: StoredSingleton, expanded: Expanded): PageAdmin {
  const { _id, ...rest } = doc;

  const shaped = {
    ...(plain(rest) as Record<string, unknown>),
    id: String(_id),
    draftState: toDraftState(doc),
    // Always present, defaulted for a page saved before layouts (ADR-078).
    layout: isPageKey(doc.key) ? resolveLayout(doc.key, doc.layout) : [],
    _expanded: expanded,
  };

  // The page's own sections vary by key, which is why `PageAdmin` is open;
  // the cast states that the required half is present.
  return shaped as unknown as PageAdmin;
}

function pickNewsletter(value: unknown): Record<string, unknown> {
  const stored = (value ?? {}) as { title?: unknown; note?: unknown; successMessage?: unknown };
  return { title: stored.title, note: stored.note, successMessage: stored.successMessage ?? null };
}

/**
 * Settings, which unlike a page has one fixed shape — so the contract closes
 * it, and this lists the fields rather than spreading the document.
 */
/** T1's media ids (ADR-143), for the `_expanded` previews. */
export function collectSettingsMediaIds(doc: StoredSingleton): string[] {
  return SETTINGS_MEDIA_PATHS.map((path) => asId(doc[path])).filter(
    (id): id is string => id !== undefined
  );
}

const SETTINGS_MEDIA_PATHS = MEDIA_REFS.filter((ref) => ref.model === 'Settings').map(
  (ref) => ref.path
);

export function toAdminSettings(doc: StoredSingleton, expanded: Expanded = {}): SettingsAdmin {
  const shaped = {
    id: String(doc._id),
    revision: doc.revision,
    draftState: toDraftState(doc),
    firmName: doc.firmName,
    legalDescriptor: doc.legalDescriptor,
    tagline: doc.tagline,
    foundedYear: doc.foundedYear,
    phone: doc.phone ?? null,
    email: doc.email ?? null,
    socials: plain(doc.socials),
    copyright: doc.copyright,
    faqSection: plain(doc.faqSection),
    stillHaveQuestions: plain(doc.stillHaveQuestions),
    contactCallout: plain(doc.contactCallout),
    aboutAnchors: plain(doc.aboutAnchors ?? []),
    footerLinks: plain(doc.footerLinks ?? []),
    legalLinks: plain(doc.legalLinks ?? []),
    // Picked rather than copied: documents saved before ADR-066 still hold
    // `enabled`, which the contract no longer has.
    newsletter: pickNewsletter(doc.newsletter),
    menu: plain(doc.menu ?? null),
    announcement: plain(doc.announcement ?? null),
    contactDirectory: plain(doc.contactDirectory ?? []),
    notFoundPage: plain(doc.notFoundPage ?? null),
    unsubscribePage: plain(doc.unsubscribePage ?? null),
    searchPage: plain(doc.searchPage ?? null),
    mandatePage: plain(doc.mandatePage ?? null),
    logo: asId(doc.logo) ?? null,
    favicon: asId(doc.favicon) ?? null,
    shareImage: asId(doc.shareImage) ?? null,
    seoDefaults: plain(doc.seoDefaults ?? null),
    _expanded: expanded,
  };

  return shaped as unknown as SettingsAdmin;
}
