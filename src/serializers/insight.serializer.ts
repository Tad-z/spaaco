import type {
  InsightAuthor,
  InsightAuthorWriter,
  InsightCard,
  InsightCta,
  InsightDetail,
  InsightDetailCta,
  InsightEvent,
  InsightNewsletter,
  InsightPublication,
  InsightRef,
  InsightType,
  Link,
  Seo,
} from '../types/api.js';
import type {
  IInsight,
  IInsightEvent,
  IInsightNewsletter,
  IInsightPublication,
} from '../interfaces/insight.interface.js';
import type { IMedia } from '../interfaces/media.interface.js';
import { EXCLUDED_FROM_MAIN_LISTING, defaultCategoryLabel } from '../constants/enums.js';
import { toGallery, toNullableDocument, toNullableImage } from './image.serializer.js';
import { toRef as practiceAreaRef } from './practice-area.serializer.js';
import type { PracticeAreaRefSource } from './practice-area.serializer.js';
import { toSummary as personSummary } from './person.serializer.js';
import type { PersonSummarySource } from './person.serializer.js';
import { toTopicRef } from './topic.serializer.js';

/**
 * Insight cards.
 *
 * Chips, the author block and the CTA are all computed here rather than left
 * to the frontend, because each encodes a rule from the designs that would
 * otherwise be re-implemented — and drift — in the UI.
 */

/** Structural minimum: exactly the fields a card renders. */
export interface InsightCardSource {
  _id: { toString: () => string };
  slug: string;
  title: string;
  excerpt?: string | null;
  format: IInsight['format'];
  /** Absent on a post saved before types (ADR-091); its format says which. */
  type?: InsightType | null;
  event?: IInsightEvent | null;
  categories: IInsight['categories'];
  /** The categories' current names, in the same order, when the service has them (ADR-092). */
  categoryLabels?: readonly string[];
  publishedAt?: Date | null;
  featured: boolean;
  practiceAreas?: PracticeAreaRefSource[];
  /** Populated; a deleted topic is null (ADR-155). */
  topics?: readonly ({ slug: string; name: string } | null)[];
  /** Null means the firm is the author, not that the field is unset. */
  author?: PersonSummarySource | null;
  /** A writer with no attorney profile, shown when `author` is null (ADR-060). */
  authorName?: string | null;
  /** That writer's photo (ADR-064). */
  authorPhoto?: IMedia | null;
  coverImage?: IMedia | null;
}

/** A co-author: an attorney, populated, or anyone else by name (ADR-064). */
export interface InsightCoAuthorSource {
  person?: PersonSummarySource | null;
  name?: string | null;
  photo?: IMedia | null;
}

export interface InsightDetailSource extends InsightCardSource {
  body?: string | null;
  videoUrl?: string | null;
  externalUrl?: string | null;
  /** The populated PDF, when the article's link is an uploaded document. */
  document?: IMedia | null;
  coAuthors?: InsightCoAuthorSource[];
  /** Populated photos and videos, in order (ADR-072). */
  gallery?: readonly (IMedia | null)[];
  /** The post types' fields (ADR-091). */
  linkedPerson?: PersonSummarySource | null;
  newsletter?: IInsightNewsletter | null;
  publication?: IInsightPublication | null;
  linkedPost?: InsightRefSource | null;
  linkedFrom?: readonly InsightRefSource[];
  seo?: { title?: string | null; description?: string | null; ogImage?: IMedia | null } | null;
}

/** Another post, as a link (ADR-091). */
export interface InsightRefSource {
  _id: { toString: () => string };
  slug: string;
  title: string;
  type?: InsightType | null;
  format: IInsight['format'];
}

const FIRM_NAME = 'SPA AJIBADE & Co.';

/** The firm as author. The frontend supplies the logo mark; it is its asset. */
export const FIRM_AUTHOR: InsightAuthor = {
  type: 'firm',
  name: FIRM_NAME,
  label: 'Law Firm',
};

const isPopulatedPerson = (
  person: PersonSummarySource | null | undefined
): person is PersonSummarySource =>
  person !== null && person !== undefined && typeof person.firstName === 'string';

const isName = (name: string | null | undefined): name is string =>
  typeof name === 'string' && name.trim() !== '';

/** A writer with no profile: their name and photo, labelled by their part (ADR-064). */
const toWriter = (
  name: string,
  photo: IMedia | null | undefined,
  label: 'Author' | 'Co-author'
): InsightAuthorWriter => ({
  type: 'writer',
  name: name.trim(),
  label,
  photo: toNullableImage(photo),
});

/**
 * An attorney, a named writer without a profile, or the firm.
 *
 * A named writer (former staff, a guest) is a `writer`, with their photo and
 * "Author" as the label (ADR-064). A null author, or one filtered out as a
 * draft, falls back to the firm.
 */
export function toAuthor(
  author: PersonSummarySource | null | undefined,
  authorName?: string | null,
  authorPhoto?: IMedia | null
): InsightAuthor {
  if (isPopulatedPerson(author)) return { type: 'person', person: personSummary(author) };
  if (isName(authorName)) return toWriter(authorName, authorPhoto, 'Author');
  return FIRM_AUTHOR;
}

/**
 * The co-authors after the author, in order (ADR-064). An attorney whose
 * profile is a draft, or a reference that did not populate, is left out
 * rather than shown as the firm.
 */
export function toCoAuthors(coAuthors: readonly InsightCoAuthorSource[] = []): InsightAuthor[] {
  return coAuthors.flatMap((coAuthor): InsightAuthor[] => {
    if (isPopulatedPerson(coAuthor.person)) {
      return [{ type: 'person', person: personSummary(coAuthor.person) }];
    }
    // A draft attorney populates to null and has no name, so drops out here.
    return isName(coAuthor.name) ? [toWriter(coAuthor.name, coAuthor.photo, 'Co-author')] : [];
  });
}

/** A post's type; one saved before types is an article or a video by its format (ADR-091). */
export const typeOf = (insight: {
  type?: InsightType | null;
  format: IInsight['format'];
}): InsightType => (insight.format === 'video' ? 'video' : (insight.type ?? 'article'));

/**
 * An event's details, with `isPast` worked out now: the end, or the start when
 * there is no end, has gone by. A past event hides its registration link when
 * the firm chose to close registration (ADR-091).
 */
export function toEvent(event: IInsightEvent, now: Date = new Date()): InsightEvent {
  const last = event.endsAt ?? event.startsAt ?? null;
  const isPast = last !== null && last.getTime() < now.getTime();

  return {
    startsAt: event.startsAt?.toISOString() ?? null,
    endsAt: event.endsAt?.toISOString() ?? null,
    venue: event.venue ?? null,
    registrationUrl: isPast && event.closeRegistration ? null : (event.registrationUrl ?? null),
    isPast,
  };
}

const toEventOf = (insight: InsightCardSource): InsightEvent | null =>
  typeOf(insight) === 'event' && insight.event ? toEvent(insight.event) : null;

export const toRef = (insight: InsightRefSource): InsightRef => ({
  id: insight._id.toString(),
  slug: insight.slug,
  title: insight.title,
  type: typeOf(insight),
});

/** Article cards read "Read More"; video cards read "Watch Video". */
export function toCta(format: IInsight['format']): InsightCta {
  return format === 'video'
    ? { label: 'Watch Video', kind: 'watch_video' }
    : { label: 'Read More', kind: 'read_more' };
}

/**
 * The labels a card shows: its category, then its first practice area. With
 * no practice area there is one label, never a second category (ADR-069).
 */
export function toChips(insight: InsightCardSource): string[] {
  const [category] = toCategoryLabels(insight);
  if (category === undefined) return [];

  const firstArea = insight.practiceAreas?.[0];
  return firstArea ? [category, firstArea.title] : [category];
}

/** Each category's name as the firm has it, or the built-in label (ADR-092). */
const toCategoryLabels = (insight: InsightCardSource): string[] =>
  insight.categories.map(
    (category, index) => insight.categoryLabels?.[index] ?? defaultCategoryLabel(category)
  );

export function toCard(insight: InsightCardSource): InsightCard {
  return {
    id: insight._id.toString(),
    slug: insight.slug,
    title: insight.title,
    excerpt: insight.excerpt ?? null,
    format: insight.format,
    type: typeOf(insight),
    event: toEventOf(insight),
    categories: insight.categories,
    categoryLabels: toCategoryLabels(insight),
    practiceAreas: (insight.practiceAreas ?? []).map(practiceAreaRef),
    topics: (insight.topics ?? []).flatMap((topic) => (topic ? [toTopicRef(topic)] : [])),
    chips: toChips(insight),
    author: toAuthor(insight.author, insight.authorName, insight.authorPhoto),
    coverImage: toNullableImage(insight.coverImage),
    publishedAt: insight.publishedAt?.toISOString() ?? null,
    featured: insight.featured,
    cta: toCta(insight.format),
  };
}

/** The label when the link opens the post's own uploaded PDF (ADR-156). */
export const PDF_CTA_LABEL = 'Read the full article (PDF)';

/**
 * The link for the post (ADR-051). A video goes to its video; an article to
 * its external URL or its uploaded PDF, and has none when it has neither. The
 * PDF reads "Read the full article (PDF)" (ADR-156).
 */
export function toDetailCta(insight: InsightDetailSource): InsightDetailCta | null {
  if (insight.format === 'video') {
    return insight.videoUrl ? { label: 'Watch Video', url: insight.videoUrl } : null;
  }

  // An external publication reads "Read on ICLG", and offers its PDF only when
  // the publisher's terms allow it (ADR-091).
  const external = typeOf(insight) === 'external_publication';
  const publisher = insight.publication?.publisher;

  if (insight.externalUrl) {
    const label = external && publisher ? `Read on ${publisher}` : 'Read Article';
    return { label, url: insight.externalUrl };
  }

  const document = sharedDocument(insight);
  return document ? { label: PDF_CTA_LABEL, url: document.url } : null;
}

/** The uploaded PDF, unless it is an external publication the firm may not share. */
const sharedDocument = (insight: InsightDetailSource): ReturnType<typeof toNullableDocument> =>
  typeOf(insight) === 'external_publication' && insight.publication?.shareDocument !== true
    ? null
    : toNullableDocument(insight.document);

function toPublication(insight: InsightDetailSource): InsightPublication | null {
  if (typeOf(insight) !== 'external_publication') return null;
  return {
    publisher: insight.publication?.publisher ?? null,
    url: insight.externalUrl ?? null,
    document: sharedDocument(insight),
  };
}

function toNewsletter(insight: InsightDetailSource): InsightNewsletter | null {
  if (typeOf(insight) !== 'newsletter' || !insight.newsletter) return null;
  return { issue: insight.newsletter.issue ?? null, contents: [...insight.newsletter.contents] };
}

const toInsightSeo = (seo: InsightDetailSource['seo']): Seo => ({
  title: seo?.title ?? null,
  description: seo?.description ?? null,
  ogImage: toNullableImage(seo?.ogImage),
});

/** Pro bono stories belong to the Responsible Business page; everything else to the listing. */
export function toBackLink(insight: Pick<InsightCardSource, 'categories'>): Link {
  // The one excluded category is the Responsible Business grid (ADR-049).
  return insight.categories.some((category) => EXCLUDED_FROM_MAIN_LISTING.includes(category))
    ? {
        label: 'Back to Pro Bono & Community Commitment',
        href: '/responsible-business',
        kind: 'internal',
      }
    : { label: 'Back to Insights & News', href: '/insights', kind: 'internal' };
}

export function toDetail(insight: InsightDetailSource, related: InsightCard[] = []): InsightDetail {
  return {
    ...toCard(insight),
    cta: toDetailCta(insight),
    backLink: toBackLink(insight),
    body: insight.body ?? null,
    videoUrl: insight.videoUrl ?? null,
    related,
    coAuthors: toCoAuthors(insight.coAuthors),
    gallery: toGallery(insight.gallery),
    linkedPerson: isPopulatedPerson(insight.linkedPerson)
      ? personSummary(insight.linkedPerson)
      : null,
    newsletter: toNewsletter(insight),
    publication: toPublication(insight),
    linkedPost: insight.linkedPost ? toRef(insight.linkedPost) : null,
    linkedFrom: (insight.linkedFrom ?? []).map(toRef),
    seo: toInsightSeo(insight.seo),
  };
}
