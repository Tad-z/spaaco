import type {
  InsightCard,
  LeaverSummary,
  PersonDetail,
  PersonPublication,
  PersonSummary,
  PracticeAreaLead,
  PracticeAreaLink,
  StoryCard,
} from '../types/api.js';
import type { IEducation, IPerson, IPersonRecognition } from '../interfaces/person.interface.js';
import type { IMedia } from '../interfaces/media.interface.js';
import { PERSON_ROLES } from '../constants/enums.js';
import { toNullableDocument, toNullableImage } from './image.serializer.js';
import type { MediaSource } from './image.serializer.js';
import { toLink as practiceAreaLink } from './practice-area.serializer.js';
import type { PracticeAreaLinkSource } from './practice-area.serializer.js';
import { toRef as officeRef } from './office.serializer.js';
import type { OfficeRefSource } from './office.serializer.js';

/**
 * Attorney payloads.
 *
 * `displayName` and `roleLabel` are derived here rather than stored, so
 * renaming a role label never needs a data migration.
 *
 * Every summary carries the card's back face — `cardBio` and the practice-area
 * chips — because every person card flips (ADR-052).
 */

/**
 * Structural minimums, not `Omit<IPerson, ...>`: a serializer should declare
 * exactly what it reads, so any query that supplies those fields satisfies it
 * regardless of how the rest of the document is shaped.
 */
export interface PersonSummarySource {
  _id: { toString: () => string };
  slug: string;
  honorific?: string | null;
  firstName: string;
  lastName: string;
  postNominals?: string | null;
  role: IPerson['role'];
  /** Shown instead of the role name when set (ADR-061). */
  jobTitle?: string | null;
  photo?: IMedia | null;
  linkedinUrl?: string | null;
  cardBio?: string | null;
  /** Populated chips. An unpopulated id reads as absent. */
  practiceAreas?: readonly unknown[];
  /** Populated, it leads the chips (ADR-071). */
  primaryPracticeArea?: unknown;
}

export interface PersonDetailSource extends PersonSummarySource {
  instagramUrl?: string | null;
  email?: string | null;
  bio?: string | null;
  quote?: string | null;
  primaryPracticeArea?: PracticeAreaLinkSource | null;
  education?: IEducation | null;
  memberships?: string[];
  /** Populated: a link to a draft insight reads as null. */
  publications?: readonly {
    title: string;
    date?: string | null;
    label?: string | null;
    insight?: { slug: string } | null;
    publisher?: string | null;
    url?: string | null;
    year?: number | null;
    /** Populated. */
    document?: MediaSource;
  }[];
  recognition?: readonly IPersonRecognition[];
  office?: OfficeRefSource | null;
}

/**
 * The designs show no honorific except "Dr.", so Mr./Mrs. are stored for the
 * About copy but omitted from the display name. Post-nominals are appended.
 */
export function toDisplayName(
  person: Pick<IPerson, 'honorific' | 'firstName' | 'lastName' | 'postNominals'>
): string {
  const prefix = person.honorific === 'Dr.' ? 'Dr. ' : '';
  const suffix = person.postNominals ? `, ${person.postNominals}` : '';
  return `${prefix}${person.firstName} ${person.lastName}${suffix}`;
}

/** The role's name, or the person's own title when one is set; a blank title counts as unset (ADR-061). */
export const toRoleLabel = (role: IPerson['role'], jobTitle?: string | null): string => {
  const title = jobTitle?.trim() ?? '';
  return title === '' ? PERSON_ROLES.labels[role] : title;
};

const isAreaLinkSource = (value: unknown): value is PracticeAreaLinkSource =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { slug?: unknown }).slug === 'string' &&
  typeof (value as { title?: unknown }).title === 'string';

/**
 * One list of a person's areas, with the primary first when there is one
 * (ADR-071). Populated areas only: a draft area was already filtered out.
 */
const toChips = (areas: readonly unknown[] | undefined, primary: unknown): PracticeAreaLink[] => {
  const chips = (areas ?? []).filter(isAreaLinkSource).map(practiceAreaLink);
  if (!isAreaLinkSource(primary)) return chips;

  const first = practiceAreaLink(primary);
  return [first, ...chips.filter((chip) => chip.slug !== first.slug)];
};

export function toSummary(person: PersonSummarySource): PersonSummary {
  return {
    id: person._id.toString(),
    slug: person.slug,
    displayName: toDisplayName(person),
    role: person.role,
    roleLabel: toRoleLabel(person.role, person.jobTitle),
    photo: toNullableImage(person.photo),
    linkedinUrl: person.linkedinUrl ?? null,
    cardBio: person.cardBio ?? null,
    practiceAreas: toChips(person.practiceAreas, person.primaryPracticeArea),
  };
}

/** The "Practice Lead" card: a summary plus the address behind its email icon. */
export function toLead(person: PersonSummarySource & { email?: string | null }): PracticeAreaLead {
  return { ...toSummary(person), email: person.email ?? null };
}

const MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** An insight as a line in the Recent Publications section. */
const cardToPublication = (card: InsightCard): PersonPublication => ({
  title: card.title,
  date: card.publishedAt ? MONTH_YEAR.format(new Date(card.publishedAt)) : null,
  label: card.practiceAreas[0]?.title ?? card.categoryLabels[0] ?? null,
  insightSlug: card.slug,
  publisher: null,
  url: null,
  year: card.publishedAt ? new Date(card.publishedAt).getUTCFullYear() : null,
  document: null,
});

/** The firm's list when the profile has one, otherwise their latest insights (ADR-070). */
const toPublications = (
  listed: PersonDetailSource['publications'],
  recentPublications: InsightCard[]
): PersonPublication[] =>
  listed && listed.length > 0
    ? listed.map((publication) => ({
        title: publication.title,
        date: publication.date ?? null,
        label: publication.label ?? null,
        insightSlug: publication.insight?.slug ?? null,
        publisher: publication.publisher ?? null,
        url: publication.url ?? null,
        year: publication.year ?? null,
        document: toNullableDocument(publication.document),
      }))
    : recentPublications.map(cardToPublication);

export function toDetail(
  person: PersonDetailSource,
  recentPublications: InsightCard[] = [],
  community: StoryCard[] = []
): PersonDetail {
  return {
    ...toSummary(person),
    firstName: person.firstName,
    lastName: person.lastName,
    honorific: person.honorific ?? null,
    postNominals: person.postNominals ?? null,
    instagramUrl: person.instagramUrl ?? null,
    // Public since v2: the profile shows it (ADR-052).
    email: person.email ?? null,
    bio: person.bio ?? null,
    quote: person.quote ?? null,
    primaryPracticeArea: person.primaryPracticeArea
      ? practiceAreaLink(person.primaryPracticeArea)
      : null,
    education: {
      intro: person.education?.intro ?? null,
      entries: (person.education?.entries ?? []).map((entry) => ({
        qualification: entry.qualification,
        year: entry.year ?? null,
      })),
    },
    memberships: person.memberships ?? [],
    office: person.office ? officeRef(person.office) : null,
    publications: toPublications(person.publications, recentPublications),
    recognition: (person.recognition ?? []).map((item) => ({
      quote: item.quote,
      source: item.source,
      year: item.year ?? null,
    })),
    recentPublications,
    community,
  };
}

/** What the leaver dialog lists (ADR-087). */
export function toLeaverSummary(summary: {
  insights: number;
  keyContactFor: readonly { _id: { toString: () => string }; slug: string; title: string }[];
  onHome: boolean;
  leftAt: Date | null;
}): LeaverSummary {
  return {
    insights: summary.insights,
    keyContactFor: summary.keyContactFor.map((area) => ({
      id: area._id.toString(),
      slug: area.slug,
      title: area.title,
    })),
    onHome: summary.onHome,
    leftAt: summary.leftAt?.toISOString() ?? null,
  };
}
