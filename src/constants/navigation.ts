import type { LinkKind } from '../types/api.js';

/**
 * The main navigation skeleton.
 *
 * The six top-level entries live here rather than in a collection because the
 * site's navigation is fixed by the designs — the firm edits content, not
 * structure (ADR-004). Two entries have dropdowns, and neither is typed here
 * (ADR-050): About Us lists the anchors kept in settings, which the firm can
 * reword, and Insights & News lists the public insight categories.
 */
export interface NavEntry {
  readonly label: string;
  readonly href: string;
  readonly kind: LinkKind;
  /** Where this entry's dropdown comes from, if it has one. */
  readonly dropdown?: 'aboutAnchors' | 'insightCategories';
}

export const NAV_ENTRIES: readonly NavEntry[] = [
  { label: 'Home', href: '/', kind: 'internal' },
  { label: 'About Us', href: '/about', kind: 'internal', dropdown: 'aboutAnchors' },
  { label: 'Practice Areas', href: '/practice-areas', kind: 'internal' },
  { label: 'Our People', href: '/people', kind: 'internal' },
  {
    label: 'Insights & News',
    href: '/insights',
    kind: 'internal',
    dropdown: 'insightCategories',
  },
  { label: 'Careers', href: '/careers', kind: 'internal' },
] as const;

/**
 * The About sections the About Us menu can link to (ADR-085), each with its
 * anchor on the page and what it shows when the editor has not set a menu
 * name or the "show in menu" switch. The defaults match the menu the site
 * had before: every section but the stats.
 */
export const ABOUT_MENU_SECTIONS = [
  { section: 'story', anchor: 'story', name: 'Our Story', show: true },
  { section: 'stats', anchor: 'track-record', name: 'Our Track Record', show: false },
  { section: 'missionSection', anchor: 'mission', name: 'Mission, Vision & Values', show: true },
  { section: 'principles', anchor: 'principles', name: 'Our Principles', show: true },
  { section: 'awardsList', anchor: 'recognition', name: 'Recognition', show: true },
] as const;

export type AboutMenuSection = (typeof ABOUT_MENU_SECTIONS)[number]['section'];

/**
 * Addresses the site already uses at the top level, which a custom page
 * (served at `/{slug}`, ADR-103) may not take.
 */
export const RESERVED_PAGE_SLUGS: readonly string[] = [
  'about',
  'about-us',
  'admin',
  'api',
  'careers',
  'custom-pages',
  'discuss',
  'discuss-a-mandate',
  'docs',
  'faq',
  'faqs',
  'files',
  'insights',
  'jobs',
  'legal',
  'media',
  'offices',
  'our-people',
  'people',
  'practice-areas',
  'privacy',
  'recognition',
  'recognitions',
  'responsible-business',
  'search',
  'terms',
  'unsubscribe',
  'wp-content',
];
