import type { PageKey } from '../types/api.js';

/**
 * Each page key's own sections, in the order the live site shows them: what a
 * page's `layout` orders and hides (ADR-078).
 *
 * These are the page document's stored sections, minus `seo` (not a section
 * of the page) and the Insights `categoryCovers` (stand-in covers, not a band
 * on the page). A unit test holds this list to the per-key Zod schemas, so a
 * section added to a page must be added here too.
 */
export const PAGE_SECTIONS: Readonly<Record<PageKey, readonly string[]>> = {
  home: [
    'hero',
    'aboutFirm',
    'eventFeature',
    'videoShowcase',
    'recognitionSection',
    'practiceSection',
    'leadershipSection',
    'whyChooseUs',
    'insightsSection',
  ],
  about: ['hero', 'story', 'stats', 'missionSection', 'principles', 'awardsList'],
  'practice-areas': ['hero', 'gridSection', 'csrBanner'],
  people: ['hero', 'directorySection'],
  insights: ['hero', 'listingSection'],
  careers: ['hero', 'jobsSection'],
  faq: ['hero'],
  offices: ['hero', 'officesSection', 'contactsSection'],
  recognition: ['directoryPage'],
  'responsible-business': [
    'title',
    'images',
    'intro',
    'impactSummary',
    'featuredStory',
    'partnerWithUs',
    'backLink',
  ],
};

/**
 * Shared blocks a page's layout also lists, as cards to move and hide (E1,
 * ADR-136). Their content is edited once in Shared blocks, not on the page, so
 * they cannot be deleted from one. The FAQ page's own content is its FAQs.
 */
export const SHARED_SECTIONS = ['faqs', 'closingBanner'] as const;

/** Every card a page's layout lists: its own sections, then the shared ones. */
export const layoutSections = (key: PageKey): readonly string[] => [
  ...PAGE_SECTIONS[key],
  ...SHARED_SECTIONS.filter((section) => key !== 'faq' || section !== 'faqs'),
];

/** Page document fields that are not sections a layout lists. */
export const NON_SECTION_FIELDS: readonly string[] = [
  'seo',
  'categoryCovers',
  // Insights settings, not bands of the page (ADR-094).
  'featuredCarousel',
  'listing',
  'layout',
  'sections',
];
