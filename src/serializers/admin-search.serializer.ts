import {
  EMPLOYMENT_TYPES,
  INSIGHT_CATEGORIES,
  PAGE_KEYS,
  PERSON_ROLES,
} from '../constants/enums.js';
import type {
  AdminSearchResult,
  AdminSearchResults,
  EmploymentType,
  InsightCategory,
  PersonRole,
} from '../types/api.js';

/** The admin search's groups, each result with the dashboard path that opens it (ADR-082). */

type Doc = Record<string, unknown> & { _id: { toHexString: () => string }; status: string };

interface Sources {
  people: Doc[];
  practiceAreas: Doc[];
  insights: Doc[];
  jobs: Doc[];
  faqs: Doc[];
  pageSections: { pageKey: keyof typeof PAGE_KEYS.labels; section: string; text: string }[];
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function result(
  doc: Doc,
  collection: string,
  title: string,
  subtitle: string | null
): AdminSearchResult {
  const id = doc._id.toHexString();
  return {
    id,
    title,
    subtitle,
    status: doc.status === 'published' ? 'published' : 'draft',
    path: `/content/${collection}/${id}`,
  };
}

const personName = (doc: Doc): string =>
  [doc.honorific, doc.firstName, doc.lastName].map(text).filter(Boolean).join(' ') +
  (text(doc.postNominals) ? `, ${text(doc.postNominals)}` : '');

const personSubtitle = (doc: Doc): string | null =>
  text(doc.jobTitle) || PERSON_ROLES.labels[doc.role as PersonRole] || null;

const firstCategory = (doc: Doc): string | null => {
  const [category] = Array.isArray(doc.categories) ? (doc.categories as InsightCategory[]) : [];
  return category === undefined ? null : INSIGHT_CATEGORIES.labels[category];
};

export function toAdminSearchResults(sources: Sources): AdminSearchResults {
  return {
    people: sources.people.map((doc) =>
      result(doc, 'people', personName(doc), personSubtitle(doc))
    ),
    practiceAreas: sources.practiceAreas.map((doc) =>
      result(doc, 'practice-areas', text(doc.title), text(doc.shortLabel) || null)
    ),
    insights: sources.insights.map((doc) =>
      result(doc, 'insights', text(doc.title), firstCategory(doc))
    ),
    jobs: sources.jobs.map((doc) =>
      result(
        doc,
        'jobs',
        text(doc.title),
        (EMPLOYMENT_TYPES.labels[doc.employmentType as EmploymentType] as string | undefined) ??
          null
      )
    ),
    faqs: sources.faqs.map((doc) => result(doc, 'faqs', text(doc.question), null)),
    pageSections: sources.pageSections.map((match) => ({
      pageKey: match.pageKey,
      section: match.section,
      title: match.text,
      subtitle: `${PAGE_KEYS.labels[match.pageKey]} → ${match.section}`,
      path: `/pages/${match.pageKey}#${match.section}`,
    })),
  };
}
