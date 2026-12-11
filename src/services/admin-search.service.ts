import type { Model, Types } from 'mongoose';
import { ADMIN_SEARCH } from '../config/constants.js';
import { Faq, Insight, Job, Page, Person, PracticeArea } from '../models/index.js';
import { PAGE_SCHEMAS } from '../validators/pages/index.js';
import type { PageKey } from '../types/api.js';

/**
 * The dashboard's search box (ADR-082): every collection an editor edits and
 * the sections of the page documents, drafts included, each word required to
 * match somewhere. Each group is one entry in `GROUPS`, which is where
 * bookings join with A7. Found people and practice areas also bring where
 * they show and the posts the people wrote (ADR-136).
 */

export type SearchDoc = Record<string, unknown> & { _id: Types.ObjectId; status: string };

export interface SectionMatch {
  readonly pageKey: PageKey;
  readonly section: string;
  readonly text: string;
}

/**
 * Where a found person or practice area shows (E5, ADR-136): on Home's Our
 * People or practice tabs, or as a practice area's lead or key contact.
 */
export type Placement =
  | { readonly kind: 'homePeople'; readonly person: SearchDoc }
  | { readonly kind: 'homeAreas'; readonly area: SearchDoc }
  | {
      readonly kind: 'areaLead' | 'areaContact';
      readonly person: SearchDoc;
      readonly area: SearchDoc;
    };

/** A post a found person wrote, with their part in it. */
export interface AuthoredPost {
  readonly post: SearchDoc;
  readonly part: 'author' | 'coAuthor';
}

export interface AdminSearchSources {
  people: SearchDoc[];
  practiceAreas: SearchDoc[];
  insights: SearchDoc[];
  jobs: SearchDoc[];
  faqs: SearchDoc[];
  pageSections: SectionMatch[];
  placements: Placement[];
  authoredPosts: AuthoredPost[];
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const wordsOf = (q: string): string[] => q.trim().split(/\s+/).filter(Boolean);

/** Every word must match at least one of the fields. */
export const everyWordIn = (
  words: string[],
  fields: readonly string[]
): Record<string, unknown> => ({
  $and: words.map((word) => {
    const pattern = new RegExp(escapeRegex(word), 'i');
    return { $or: fields.map((field) => ({ [field]: pattern })) };
  }),
});

const find = (model: Model<unknown>, fields: string[], select: string) => (words: string[]) =>
  model
    .find(everyWordIn(words, fields))
    .select(`${select} status`)
    .sort({ updatedAt: -1 })
    .limit(ADMIN_SEARCH.resultsPerGroup)
    .lean<SearchDoc[]>();

/** Strings in a section worth matching: what an editor would call its name. */
const SECTION_TEXT_FIELDS = ['title', 'eyebrow', 'headline', 'heading', 'subtitle'];

async function findSections(words: string[]): Promise<SectionMatch[]> {
  const pages = await Page.find().lean<(Record<string, unknown> & { key: PageKey })[]>();
  const lowered = words.map((word) => word.toLowerCase());
  const matches: SectionMatch[] = [];

  for (const page of pages) {
    const shape = (PAGE_SCHEMAS[page.key] as { shape?: Record<string, unknown> }).shape ?? {};

    for (const section of Object.keys(shape).filter((name) => name !== 'seo')) {
      const value = page[section];
      if (typeof value !== 'object' || value === null) continue;

      for (const field of SECTION_TEXT_FIELDS) {
        const text = (value as Record<string, unknown>)[field];
        if (typeof text !== 'string') continue;
        if (lowered.every((word) => text.toLowerCase().includes(word))) {
          matches.push({ pageKey: page.key, section, text });
          break;
        }
      }
      if (matches.length >= ADMIN_SEARCH.resultsPerGroup) return matches;
    }
  }

  return matches;
}

const asModel = (model: unknown): Model<unknown> => model as Model<unknown>;

const has = (list: unknown, id: Types.ObjectId): boolean =>
  Array.isArray(list) && list.some((item) => String(item) === id.toHexString());

const listIn = (section: unknown, field: string): unknown =>
  typeof section === 'object' && section !== null
    ? (section as Record<string, unknown>)[field]
    : undefined;

/** Where the found people and practice areas show (ADR-136). */
async function findPlacements(
  people: SearchDoc[],
  areas: SearchDoc[]
): Promise<{ placements: Placement[]; authoredPosts: AuthoredPost[] }> {
  if (people.length === 0 && areas.length === 0) return { placements: [], authoredPosts: [] };
  const ids = people.map((person) => person._id);

  const [home, leading, posts] = await Promise.all([
    Page.findOne({ key: 'home' })
      .select('leadershipSection practiceSection')
      .lean<Record<string, unknown> | null>(),
    ids.length === 0
      ? Promise.resolve([])
      : PracticeArea.find({ $or: [{ lead: { $in: ids } }, { keyContacts: { $in: ids } }] })
          .select('title shortLabel lead keyContacts status')
          .limit(ADMIN_SEARCH.resultsPerGroup)
          .lean<SearchDoc[]>(),
    ids.length === 0
      ? Promise.resolve([])
      : Insight.find({ $or: [{ author: { $in: ids } }, { 'coAuthors.person': { $in: ids } }] })
          .select('title categories author status')
          .sort({ updatedAt: -1 })
          .limit(ADMIN_SEARCH.resultsPerGroup)
          .lean<SearchDoc[]>(),
  ]);

  const placements: Placement[] = [];
  const homePeople = listIn(home?.leadershipSection, 'people');
  const homeAreas = listIn(home?.practiceSection, 'areas');
  for (const person of people) {
    if (has(homePeople, person._id)) placements.push({ kind: 'homePeople', person });
    for (const area of leading) {
      if (String(area.lead) === person._id.toHexString()) {
        placements.push({ kind: 'areaLead', person, area });
      } else if (has(area.keyContacts, person._id)) {
        placements.push({ kind: 'areaContact', person, area });
      }
    }
  }
  for (const area of areas) {
    if (has(homeAreas, area._id)) placements.push({ kind: 'homeAreas', area });
  }

  const authoredPosts = posts.map((post) => ({
    post,
    part: ids.some((id) => String(post.author) === id.toHexString())
      ? ('author' as const)
      : ('coAuthor' as const),
  }));

  return { placements, authoredPosts };
}

type SearchedGroups = Omit<AdminSearchSources, 'placements' | 'authoredPosts'>;

const GROUPS: {
  [K in keyof SearchedGroups]: (words: string[]) => Promise<SearchedGroups[K]>;
} = {
  people: find(
    asModel(Person),
    ['firstName', 'lastName', 'honorific', 'postNominals', 'jobTitle'],
    'honorific firstName lastName postNominals role jobTitle'
  ),
  practiceAreas: find(asModel(PracticeArea), ['title', 'shortLabel'], 'title shortLabel'),
  insights: find(asModel(Insight), ['title', 'excerpt'], 'title categories'),
  jobs: find(asModel(Job), ['title'], 'title employmentType'),
  faqs: find(asModel(Faq), ['question'], 'question'),
  pageSections: findSections,
};

export async function adminSearch(q: string): Promise<AdminSearchSources> {
  const words = wordsOf(q);
  const [people, practiceAreas, insights, jobs, faqs, pageSections] = await Promise.all([
    GROUPS.people(words),
    GROUPS.practiceAreas(words),
    GROUPS.insights(words),
    GROUPS.jobs(words),
    GROUPS.faqs(words),
    GROUPS.pageSections(words),
  ]);

  const { placements, authoredPosts } = await findPlacements(people, practiceAreas);

  return { people, practiceAreas, insights, jobs, faqs, pageSections, placements, authoredPosts };
}
