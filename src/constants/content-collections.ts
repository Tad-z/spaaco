import type { CacheEntity } from './cache-tags.js';

/**
 * The content collections, as URL segments.
 *
 * This is an implementation grouping rather than a contract shape. The spec
 * lists each collection's paths explicitly so the dashboard gets a concrete
 * request and response type per collection (ADR-033), which leaves nothing for
 * a collection enum to describe in the contract.
 */
export const ADMIN_COLLECTIONS = [
  'practice-areas',
  'people',
  'insights',
  'offices',
  'recognition-directories',
  'awards',
  'industries',
  'faqs',
  'jobs',
  'custom-pages',
  // Responsible Business (ADR-121, ADR-122).
  'stories',
  'causes',
  'partners',
  'pro-bono',
] as const;

export type AdminCollection = (typeof ADMIN_COLLECTIONS)[number];

/**
 * What the generic CRUD factory needs to know about each content collection.
 *
 * Models are named rather than imported, so this stays a leaf module: the
 * service resolves the name through Mongoose. Everything that differs between
 * the nine collections lives here, which is what lets one set of handlers
 * serve all of them.
 */

export interface ContentCollectionConfig {
  /** Mongoose model name. */
  readonly model: string;
  /** Field the slug is generated from. */
  readonly slugSource: string;
  /** Which cache tags a write to this collection clears. */
  readonly cacheEntity: CacheEntity;
  /** Fields the admin `?q=` filter searches, as a regex over each. */
  readonly searchFields: readonly string[];
  /** Paths holding a Media id or an array of them, expanded for the dashboard's thumbnails. */
  readonly mediaPaths: readonly string[];
  /** Paths holding a Person id, expanded to a display name. */
  readonly personPaths: readonly string[];
  /**
   * Other collections that reference this one, checked before a delete so an
   * in-use record cannot be removed out from under a page.
   */
  readonly referencedBy: readonly { model: string; path: string; label: string }[];
  /** Singular noun for error messages. */
  readonly label: string;
}

export const CONTENT_COLLECTIONS: Record<AdminCollection, ContentCollectionConfig> = {
  'practice-areas': {
    model: 'PracticeArea',
    slugSource: 'title',
    cacheEntity: 'practiceArea',
    searchFields: ['title', 'shortLabel', 'summary'],
    mediaPaths: ['image', 'heroImages'],
    personPaths: ['lead', 'keyContacts'],
    referencedBy: [
      { model: 'Insight', path: 'practiceAreas', label: 'title' },
      { model: 'Job', path: 'practiceArea', label: 'title' },
      { model: 'Person', path: 'practiceAreas', label: 'lastName' },
      { model: 'Person', path: 'primaryPracticeArea', label: 'lastName' },
      { model: 'ProBonoHighlight', path: 'practiceArea', label: 'title' },
    ],
    label: 'Practice area',
  },
  people: {
    model: 'Person',
    slugSource: 'fullNameForSlug',
    cacheEntity: 'person',
    searchFields: ['firstName', 'lastName'],
    mediaPaths: ['photo', 'publications.document'],
    personPaths: [],
    referencedBy: [
      { model: 'Insight', path: 'author', label: 'title' },
      { model: 'Insight', path: 'coAuthors.person', label: 'title' },
      { model: 'Insight', path: 'linkedPerson', label: 'title' },
      { model: 'PracticeArea', path: 'lead', label: 'title' },
      { model: 'PracticeArea', path: 'keyContacts', label: 'title' },
      { model: 'Page', path: 'story.quotePerson', label: 'key' },
      { model: 'CustomPage', path: 'sections.speakers.person', label: 'name' },
      { model: 'Page', path: 'sections.speakers.person', label: 'key' },
      { model: 'Story', path: 'people', label: 'title' },
      // A ranking awarded to them (A8, ADR-134).
      { model: 'Award', path: 'awardedTo', label: 'title' },
    ],
    label: 'Attorney',
  },
  insights: {
    model: 'Insight',
    slugSource: 'title',
    cacheEntity: 'insight',
    searchFields: ['title', 'excerpt'],
    mediaPaths: ['coverImage', 'document', 'authorPhoto', 'coAuthors.photo', 'seo.ogImage'],
    personPaths: ['author', 'coAuthors.person', 'linkedPerson'],
    referencedBy: [
      { model: 'Person', path: 'publications.insight', label: 'lastName' },
      { model: 'PracticeArea', path: 'pinnedPublications', label: 'title' },
      // A gallery's event, or the post a follow-up updates (ADR-091).
      { model: 'Insight', path: 'linkedPost', label: 'title' },
    ],
    label: 'Insight',
  },
  offices: {
    model: 'Office',
    slugSource: 'name',
    cacheEntity: 'office',
    searchFields: ['name', 'address'],
    mediaPaths: ['photo'],
    personPaths: [],
    referencedBy: [
      { model: 'Person', path: 'office', label: 'lastName' },
      { model: 'Job', path: 'office', label: 'title' },
    ],
    label: 'Office',
  },
  'recognition-directories': {
    model: 'RecognitionDirectory',
    slugSource: 'name',
    cacheEntity: 'recognitionDirectory',
    searchFields: ['name'],
    mediaPaths: ['logo', 'heroImages'],
    personPaths: [],
    referencedBy: [{ model: 'Award', path: 'directory', label: 'title' }],
    label: 'Recognition directory',
  },
  awards: {
    model: 'Award',
    slugSource: 'slugSource',
    cacheEntity: 'award',
    searchFields: ['title'],
    mediaPaths: ['badge'],
    personPaths: ['awardedTo'],
    referencedBy: [],
    label: 'Award',
  },
  industries: {
    model: 'Industry',
    slugSource: 'name',
    cacheEntity: 'industry',
    searchFields: ['name'],
    mediaPaths: [],
    personPaths: [],
    referencedBy: [{ model: 'PracticeArea', path: 'industries', label: 'title' }],
    label: 'Industry',
  },
  faqs: {
    model: 'Faq',
    slugSource: 'question',
    cacheEntity: 'faq',
    searchFields: ['question'],
    mediaPaths: [],
    personPaths: [],
    referencedBy: [
      { model: 'CustomPage', path: 'sections.faqs', label: 'name' },
      { model: 'Page', path: 'sections.faqs', label: 'key' },
    ],
    label: 'FAQ',
  },
  jobs: {
    model: 'Job',
    slugSource: 'title',
    cacheEntity: 'job',
    searchFields: ['title'],
    mediaPaths: [],
    personPaths: [],
    referencedBy: [],
    label: 'Job',
  },
  // Pages the firm adds under Other pages (ADR-103).
  'custom-pages': {
    model: 'CustomPage',
    slugSource: 'name',
    cacheEntity: 'customPage',
    searchFields: ['name'],
    mediaPaths: [
      'seo.ogImage',
      'sections.image',
      'sections.images',
      'sections.video',
      'sections.poster',
      'sections.speakers.photo',
      'sections.logos.image',
    ],
    personPaths: ['sections.speakers.person'],
    referencedBy: [],
    label: 'Page',
  },
  // Responsible Business (ADR-121, ADR-122).
  stories: {
    model: 'Story',
    slugSource: 'title',
    cacheEntity: 'story',
    searchFields: ['title', 'summary', 'location'],
    mediaPaths: [
      'coverImage',
      'gallery.image',
      'videos.video',
      'videos.poster',
      'downloads.document',
      'seo.ogImage',
    ],
    personPaths: ['people'],
    referencedBy: [{ model: 'Page', path: 'featuredStory.story', label: 'key' }],
    label: 'Story',
  },
  causes: {
    model: 'Cause',
    slugSource: 'name',
    cacheEntity: 'responsibleBusiness',
    searchFields: ['name', 'description'],
    mediaPaths: [],
    personPaths: [],
    referencedBy: [{ model: 'Story', path: 'causes', label: 'title' }],
    label: 'Cause',
  },
  partners: {
    model: 'Partner',
    slugSource: 'name',
    cacheEntity: 'responsibleBusiness',
    searchFields: ['name', 'website'],
    mediaPaths: ['logo'],
    personPaths: [],
    referencedBy: [{ model: 'Story', path: 'partners', label: 'title' }],
    label: 'Partner',
  },
  'pro-bono': {
    model: 'ProBonoHighlight',
    slugSource: 'title',
    cacheEntity: 'responsibleBusiness',
    searchFields: ['title', 'summary'],
    mediaPaths: [],
    personPaths: [],
    referencedBy: [],
    label: 'Pro bono highlight',
  },
};
