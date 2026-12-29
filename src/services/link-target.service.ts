import { ADMIN_SEARCH } from '../config/constants.js';
import { EXCLUDED_FROM_MAIN_LISTING, PAGE_KEYS } from '../constants/enums.js';
import { PAGE_SECTIONS } from '../constants/page-sections.js';
import { publicPathFor } from '../helpers/redirect-path.helper.js';
import {
  CustomPage,
  Faq,
  Insight,
  LegalPage,
  Office,
  Page,
  Person,
  PracticeArea,
  Settings,
} from '../models/index.js';
import { everyWordIn, wordsOf } from './admin-search.service.js';
import type { LinkTarget, LinkTargets, PageKey } from '../types/api.js';
import type { ILink } from '../interfaces/common.interface.js';

/**
 * The link picker's "On this site" tab (ADR-082): every place a link can go,
 * with the public path to store and a warning for a live page that has nothing
 * on it yet.
 */

export type LinkTargetType = 'page' | 'section' | 'practice_area' | 'person' | 'insight';

const PUBLISHED = { status: 'published' } as const;

/** Public paths of the page documents. `recognition` holds shared labels, not a page. */
export const PAGE_PATHS: Partial<Record<PageKey, string>> = {
  home: '/',
  about: '/about',
  'practice-areas': '/practice-areas',
  people: '/people',
  insights: '/insights',
  careers: '/careers',
  faq: '/faq',
  offices: '/offices',
  'responsible-business': '/responsible-business',
};

/**
 * When a live page has nothing to show: the collection it lists is empty of
 * published items. Home, About and Careers always render something (Careers
 * has its own "no openings" state).
 */
const EMPTY_WHEN: Partial<Record<PageKey, () => Promise<boolean>>> = {
  'practice-areas': async () => !(await PracticeArea.exists(PUBLISHED)),
  people: async () => !(await Person.exists(PUBLISHED)),
  insights: async () =>
    !(await Insight.exists({
      ...PUBLISHED,
      categories: { $nin: [...EXCLUDED_FROM_MAIN_LISTING] },
    })),
  faq: async () => !(await Faq.exists(PUBLISHED)),
  offices: async () => !(await Office.exists(PUBLISHED)),
  'responsible-business': async () =>
    !(await Insight.exists({ ...PUBLISHED, categories: { $in: [...EXCLUDED_FROM_MAIN_LISTING] } })),
};

const matches = (words: string[], text: string): boolean =>
  words.every((word) => text.toLowerCase().includes(word.toLowerCase()));

async function pages(words: string[]): Promise<LinkTarget[]> {
  const [stored, legal, custom] = await Promise.all([
    Page.find().select('key').lean<{ key: PageKey }[]>(),
    LegalPage.find()
      .select('key title status')
      .sort({ title: 1 })
      .lean<{ key: string; title: string; status: string }[]>(),
    CustomPage.find()
      .select('name slug status')
      .sort({ name: 1 })
      .lean<{ name: string; slug: string; status: string }[]>(),
  ]);
  const existing = new Set(stored.map((page) => page.key));

  const fixed = await Promise.all(
    PAGE_KEYS.values
      .filter((key) => PAGE_PATHS[key] !== undefined && matches(words, PAGE_KEYS.labels[key]))
      .map(async (key): Promise<LinkTarget> => {
        const empty = EMPTY_WHEN[key];
        return {
          title: PAGE_KEYS.labels[key],
          path: PAGE_PATHS[key] ?? '/',
          status: 'published',
          isEmpty: !existing.has(key) || (empty !== undefined && (await empty())),
        };
      })
  );

  // Every legal page there is, including ones added from the template (ADR-089).
  const legalPages = legal
    .filter((doc) => matches(words, doc.title))
    .map((doc): LinkTarget => ({
      title: doc.title,
      path: `/legal/${doc.key}`,
      status: doc.status === 'published' ? 'published' : 'draft',
      isEmpty: false,
    }));

  // The pages the firm added, at the top level (ADR-103).
  const customPages = custom
    .filter((doc) => matches(words, doc.name))
    .map((doc): LinkTarget => ({
      title: doc.name,
      path: `/${doc.slug}`,
      status: doc.status === 'published' ? 'published' : 'draft',
      isEmpty: false,
    }));

  return [...fixed, ...legalPages, ...customPages];
}

/** `whyChooseUs` → `why-choose-us`, the section's anchor on its page (ADR-136). */
const anchorOf = (section: string): string =>
  section.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

/** `whyChooseUs` → `Why choose us`. */
const sectionName = (section: string): string => {
  const words = anchorOf(section).replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * The About menu's anchors, from the live settings (ADR-050), then every
 * page's sections but its hero, as "Page → Section" (ADR-136).
 */
async function sections(words: string[]): Promise<LinkTarget[]> {
  const settings = await Settings.findOne({ key: 'site' })
    .select('aboutAnchors')
    .lean<{ aboutAnchors?: ILink[] } | null>();

  const about = (settings?.aboutAnchors ?? []).map((anchor) => ({
    title: anchor.label,
    path: anchor.href,
  }));
  const others = PAGE_KEYS.values
    // About's anchors are named in settings; Responsible Business has its own (A5).
    .filter((key) => key !== 'about' && key !== 'responsible-business')
    .flatMap((key) => {
      const path = PAGE_PATHS[key];
      if (path === undefined) return [];
      return PAGE_SECTIONS[key]
        .filter((section) => section !== 'hero')
        .map((section) => ({
          title: `${PAGE_KEYS.labels[key]} → ${sectionName(section)}`,
          path: `${path}#${anchorOf(section)}`,
        }));
    });

  return [...about, ...others]
    .filter((anchor) => matches(words, anchor.title))
    .map((anchor) => ({ ...anchor, status: 'published', isEmpty: false }));
}

type Row = { slug: string; status: 'draft' | 'published' } & Record<string, unknown>;

const target = (path: string | null, title: string, row: Row): LinkTarget => ({
  title,
  path: path ?? '/',
  status: row.status,
  isEmpty: false,
});

async function practiceAreas(words: string[]): Promise<LinkTarget[]> {
  const rows = await PracticeArea.find(
    words.length ? everyWordIn(words, ['title', 'shortLabel']) : {}
  )
    .select('title slug status')
    .sort({ order: 1, title: 1 })
    .limit(50)
    .lean<Row[]>();
  return rows.map((row) =>
    target(publicPathFor('practice-areas', row.slug), String(row.title), row)
  );
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

const fullName = (row: Row): string =>
  [row.honorific, row.firstName, row.lastName].map(text).filter(Boolean).join(' ') +
  (text(row.postNominals) ? `, ${text(row.postNominals)}` : '');

async function people(words: string[]): Promise<LinkTarget[]> {
  const rows = await Person.find(
    words.length ? everyWordIn(words, ['firstName', 'lastName', 'honorific', 'postNominals']) : {}
  )
    .select('honorific firstName lastName postNominals slug status')
    .sort({ order: 1, lastName: 1 })
    .limit(words.length ? ADMIN_SEARCH.matchedTargets : ADMIN_SEARCH.defaultTargets)
    .lean<Row[]>();
  return rows.map((row) => target(publicPathFor('people', row.slug), fullName(row), row));
}

async function insights(words: string[]): Promise<LinkTarget[]> {
  const rows = await Insight.find(words.length ? everyWordIn(words, ['title']) : {})
    .select('title slug status')
    .sort({ publishedAt: -1, createdAt: -1 })
    .limit(words.length ? ADMIN_SEARCH.matchedTargets : ADMIN_SEARCH.defaultTargets)
    .lean<Row[]>();
  return rows.map((row) => target(publicPathFor('insights', row.slug), String(row.title), row));
}

export async function linkTargets(
  q: string | undefined,
  type?: LinkTargetType
): Promise<LinkTargets> {
  const words = wordsOf(q ?? '');
  const wanted = (kind: LinkTargetType): boolean => type === undefined || type === kind;
  const none = (): Promise<LinkTarget[]> => Promise.resolve([]);

  const [pageTargets, sectionTargets, areaTargets, personTargets, insightTargets] =
    await Promise.all([
      wanted('page') ? pages(words) : none(),
      wanted('section') ? sections(words) : none(),
      wanted('practice_area') ? practiceAreas(words) : none(),
      wanted('person') ? people(words) : none(),
      wanted('insight') ? insights(words) : none(),
    ]);

  return {
    pages: pageTargets,
    sections: sectionTargets,
    practiceAreas: areaTargets,
    people: personTargets,
    insights: insightTargets,
  };
}
