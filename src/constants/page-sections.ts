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
