import {
  EMPLOYMENT_TYPES,
  PAGE_KEYS,
  defaultCategoryLabel,
  PERSON_ROLES,
} from '../constants/enums.js';
import type {
  AdminSearchPlacement,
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
  placements: Placement[];
  authoredPosts: { post: Doc; part: 'author' | 'coAuthor' }[];
}

type Placement =
  | { kind: 'homePeople'; person: Doc }
  | { kind: 'homeAreas'; area: Doc }
  | { kind: 'areaLead' | 'areaContact'; person: Doc; area: Doc };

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
  return category === undefined ? null : defaultCategoryLabel(category);
};

/** "Home → Our People · Shows Dr. Kolawole Mayomi" (E5, ADR-136). */
function placement(item: Placement): AdminSearchPlacement {
  switch (item.kind) {
    case 'homePeople':
      return {
        title: 'Home → Our People',
        subtitle: `Shows ${personName(item.person)}`,
        path: '/pages/home#leadershipSection',
      };
    case 'homeAreas':
      return {
        title: 'Home → Practice Areas',
        subtitle: `Shows ${text(item.area.title)}`,
        path: '/pages/home#practiceSection',
      };
    default:
      return {
        title: `Practice Areas → ${text(item.area.title)} → Contacts`,
        subtitle: item.kind === 'areaLead' ? 'Lead partner' : 'Key contact',
        path: `/content/practice-areas/${item.area._id.toHexString()}#keyContacts`,
      };
  }
}

/** Posts found by their words, then those the found people wrote, each once. */
function postResults(sources: Sources): AdminSearchResult[] {
  const found = sources.insights.map((doc) =>
    result(doc, 'insights', text(doc.title), firstCategory(doc))
  );
  const ids = new Set(found.map((post) => post.id));
  const authored = sources.authoredPosts
    .filter(({ post }) => !ids.has(post._id.toHexString()))
    .map(({ post, part }) =>
      result(post, 'insights', text(post.title), part === 'author' ? 'Author' : 'Co-author')
    );
  return [...found, ...authored];
}

export function toAdminSearchResults(sources: Sources): AdminSearchResults {
  return {
    people: sources.people.map((doc) =>
      result(doc, 'people', personName(doc), personSubtitle(doc))
    ),
    practiceAreas: sources.practiceAreas.map((doc) =>
      result(doc, 'practice-areas', text(doc.title), text(doc.shortLabel) || null)
    ),
    insights: postResults(sources),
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
    placements: sources.placements.map(placement),
  };
}
