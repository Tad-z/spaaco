import type { Model, Types } from 'mongoose';
import { ADMIN_SEARCH } from '../config/constants.js';
import { Faq, Insight, Job, Page, Person, PracticeArea } from '../models/index.js';
import { PAGE_SCHEMAS } from '../validators/pages/index.js';
import type { PageKey } from '../types/api.js';

/**
 * The dashboard's search box (ADR-082): every collection an editor edits and
 * the sections of the page documents, drafts included, each word required to
 * match somewhere. Each group is one entry in `GROUPS`, which is where
 * bookings join with A7.
 */

export type SearchDoc = Record<string, unknown> & { _id: Types.ObjectId; status: string };

export interface SectionMatch {
  readonly pageKey: PageKey;
  readonly section: string;
  readonly text: string;
}

export interface AdminSearchSources {
  people: SearchDoc[];
  practiceAreas: SearchDoc[];
  insights: SearchDoc[];
  jobs: SearchDoc[];
  faqs: SearchDoc[];
  pageSections: SectionMatch[];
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

const GROUPS: {
  [K in keyof AdminSearchSources]: (words: string[]) => Promise<AdminSearchSources[K]>;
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

  return { people, practiceAreas, insights, jobs, faqs, pageSections };
}
