import { Types } from 'mongoose';
import { toDraftState } from './draft-state.serializer.js';
import type {
  AwardAdmin,
  CustomPageAdmin,
  CauseAdmin,
  Expanded,
  FaqAdmin,
  IndustryAdmin,
  InsightAdmin,
  JobAdmin,
  OfficeAdmin,
  PersonAdmin,
  PartnerAdmin,
  PracticeAreaAdmin,
  ProBonoHighlightAdmin,
  RecognitionDirectoryAdmin,
  StoryAdmin,
} from '../types/api.js';
import type { AdminCollection } from '../constants/content-collections.js';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import { LEGACY_SOURCES } from '../constants/enums.js';
import { valuesAt } from '../helpers/path.helper.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import { isJobClosed } from '../helpers/job-closing.helper.js';

/**
 * The editable shape: references stay as ids, exactly as the dashboard must
 * send them back, with `_expanded` carrying a minimal preview of each one so
 * thumbnails and names render without extra calls (ADR-014).
 *
 * Read-only fields are emitted, but `_expanded` is not accepted on write: the
 * write schemas are `.strict()`, so sending it back is a 400 rather than a
 * silently ignored field.
 */

export type StoredDoc = Record<string, unknown>;

const ISO = (value: unknown): string | null =>
  value instanceof Date ? value.toISOString() : typeof value === 'string' ? value : null;

const dateOrNull = (value: unknown): Date | null => {
  const iso = ISO(value);
  return iso === null ? null : new Date(iso);
};

/**
 * A reference as an id string, whether it arrived raw or populated.
 *
 * Anything else is treated as absent rather than stringified, so a malformed
 * value cannot reach the dashboard as "[object Object]".
 */
const idOrNull = (value: unknown): string | null => {
  if (typeof value === 'string') return value;
  if (value instanceof Types.ObjectId) return value.toHexString();

  if (typeof value === 'object' && value !== null && '_id' in value) {
    return idOrNull(value._id);
  }

  return null;
};

const idList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((item) => idOrNull(item)).filter((id): id is string => id !== null)
    : [];

/** Where an imported record came from (ADR-059); null for content made by hand. */
const legacyOf = (value: unknown): PersonAdmin['legacy'] => {
  if (typeof value !== 'object' || value === null) return null;
  const legacy = value as { source?: unknown; legacyId?: unknown; importedAt?: unknown };
  const importedAt = ISO(legacy.importedAt);
  const source = LEGACY_SOURCES.values.find((value) => value === legacy.source);
  if (source === undefined || typeof legacy.legacyId !== 'number' || importedAt === null) {
    return null;
  }

  return { source, legacyId: legacy.legacyId, importedAt };
};

/** Fields every content item carries, in the shape the contract declares. */
function meta(doc: StoredDoc): Record<string, unknown> {
  return {
    id: String(doc._id),
    slug: doc.slug,
    status: doc.status,
    publishedAt: ISO(doc.publishedAt),
    order: doc.order ?? 0,
    revision: doc.revision ?? 0,
    createdAt: ISO(doc.createdAt) ?? new Date(0).toISOString(),
    updatedAt: ISO(doc.updatedAt) ?? new Date(0).toISOString(),
    draftState: toDraftState(doc),
  };
}

/** A stored date as the calendar day it stands for, `YYYY-MM-DD`. */
const dayOrNull = (value: unknown): string | null => ISO(value)?.slice(0, 10) ?? null;

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Which ids in this document need a preview, and of what kind. */
export interface ExpandTargets {
  readonly mediaIds: string[];
  readonly personIds: string[];
}

export function collectExpandTargets(
  collection: AdminCollection,
  docs: readonly StoredDoc[]
): ExpandTargets {
  const config = CONTENT_COLLECTIONS[collection];
  const mediaIds = new Set<string>();
  const personIds = new Set<string>();

  // A path may hold one id, an array of them (a carousel's slides), or reach
  // into an array of sub-documents (`coAuthors.photo`).
  const idsAt = (doc: StoredDoc, path: string): string[] => idList(valuesAt(doc, path));

  for (const doc of docs) {
    for (const path of config.mediaPaths) {
      for (const id of idsAt(doc, path)) mediaIds.add(id);
    }
    for (const path of config.personPaths) {
      for (const id of idsAt(doc, path)) personIds.add(id);
    }
  }

  return { mediaIds: [...mediaIds], personIds: [...personIds] };
}

/** Embedded sub-documents as plain objects, so no Mongoose internals reach the payload. */
const plainList = (
  value: unknown,
  shape: (item: Record<string, unknown>) => Record<string, unknown>
): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value
        .filter(
          (item): item is Record<string, unknown> => typeof item === 'object' && item !== null
        )
        .map(shape)
    : [];

/** An embedded object shaped, or null when it is not there. */
const objectOrNull = (
  value: unknown,
  shape: (item: Record<string, unknown>) => Record<string, unknown>
): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null ? shape(value as Record<string, unknown>) : null;

/** An account in the review, as `{ id, name }` (ADR-093). */
const actorOf = (value: unknown): { id: string; name: string } | null =>
  objectOrNull(value, (actor) => ({
    id: idOrNull(actor.user) ?? '',
    name: typeof actor.name === 'string' ? actor.name : '',
  })) as { id: string; name: string } | null;

/** Where a post stands in review (ADR-093); null before it is first submitted. */
const reviewOf = (value: unknown): Record<string, unknown> | null =>
  objectOrNull(value, (review) => ({
    state: review.state,
    reviewer: actorOf(review.reviewer),
    submittedBy: actorOf(review.submittedBy),
    submittedAt: ISO(review.submittedAt),
    note: review.note ?? null,
    message: review.message ?? null,
    sentBackAt: ISO(review.sentBackAt),
    openedAt: ISO(review.openedAt),
    previous: objectOrNull(review.previous, (previous) => ({
      title: previous.title,
      body: previous.body ?? null,
    })),
    approvedBy: actorOf(review.approvedBy),
    approvedAt: ISO(review.approvedAt),
    comments: plainList(review.comments, (comment) => ({
      id: idOrNull(comment._id),
      author: actorOf(comment.author),
      quote: comment.quote,
      body: comment.body,
      createdAt: ISO(comment.createdAt),
      resolvedAt: ISO(comment.resolvedAt),
      resolvedBy: actorOf(comment.resolvedBy),
    })),
  }));

const approachOf = (value: unknown): { text: unknown; points: unknown[] } | null => {
  if (typeof value !== 'object' || value === null) return null;
  const approach = value as { text?: unknown; points?: unknown };
  return { text: approach.text, points: Array.isArray(approach.points) ? approach.points : [] };
};

const educationOf = (value: unknown): { intro: unknown; entries: Record<string, unknown>[] } => {
  const education = (typeof value === 'object' && value !== null ? value : {}) as {
    intro?: unknown;
    entries?: unknown;
  };
  return {
    intro: education.intro ?? null,
    entries: plainList(education.entries, (entry) => ({
      qualification: entry.qualification,
      year: entry.year ?? null,
    })),
  };
};

const shapers: Record<AdminCollection, (doc: StoredDoc) => Record<string, unknown>> = {
  'practice-areas': (doc) => ({
    title: doc.title,
    shortLabel: doc.shortLabel,
    summary: doc.summary,
    homeSummary: doc.homeSummary,
    heroIntro: doc.heroIntro,
    image: idOrNull(doc.image),
    heroImages: idList(doc.heroImages),
    overview: doc.overview ?? null,
    coreServices: plainList(doc.coreServices, (item) => ({
      title: item.title,
      description: item.description,
      icon: item.icon ?? null,
    })),
    approach: approachOf(doc.approach),
    industries: idList(doc.industries),
    lead: idOrNull(doc.lead),
    keyContacts: idList(doc.keyContacts),
    pinnedPublications: idList(doc.pinnedPublications),
    featuredOnHome: doc.featuredOnHome ?? true,
    homeOrder: doc.homeOrder ?? null,
    showInFooter: doc.showInFooter ?? true,
    // Counted by the service for the list and the item, not stored (ADR-133).
    ...(typeof doc.taggedPosts === 'number' ? { taggedPosts: doc.taggedPosts } : {}),
    seo: {
      title: (doc.seo as { title?: string | null } | undefined)?.title ?? null,
      description: (doc.seo as { description?: string | null } | undefined)?.description ?? null,
    },
  }),
  people: (doc) => ({
    honorific: doc.honorific ?? null,
    firstName: doc.firstName,
    lastName: doc.lastName,
    postNominals: doc.postNominals ?? null,
    role: doc.role,
    jobTitle: typeof doc.jobTitle === 'string' ? doc.jobTitle : null,
    photo: idOrNull(doc.photo),
    linkedinUrl: doc.linkedinUrl ?? null,
    instagramUrl: doc.instagramUrl ?? null,
    email: doc.email ?? null,
    cardBio: doc.cardBio ?? null,
    bio: doc.bio ?? null,
    quote: doc.quote ?? null,
    primaryPracticeArea: idOrNull(doc.primaryPracticeArea),
    practiceAreas: idList(doc.practiceAreas),
    education: educationOf(doc.education),
    memberships: Array.isArray(doc.memberships) ? doc.memberships : [],
    publications: plainList(doc.publications, (publication) => ({
      title: publication.title,
      date: publication.date ?? null,
      label: publication.label ?? null,
      insight: idOrNull(publication.insight),
      publisher: publication.publisher ?? null,
      url: publication.url ?? null,
      year: publication.year ?? null,
      document: idOrNull(publication.document),
    })),
    recognition: plainList(doc.recognition, (item) => ({
      quote: item.quote,
      source: item.source,
      year: item.year ?? null,
    })),
    office: idOrNull(doc.office),
    featuredInLeadership: doc.featuredInLeadership ?? false,
    leftAt: ISO(doc.leftAt),
    legacy: legacyOf(doc.legacy),
  }),
  insights: (doc) => ({
    title: doc.title,
    excerpt: doc.excerpt ?? null,
    body: doc.body ?? null,
    format: doc.format,
    videoUrl: doc.videoUrl ?? null,
    // Saved before post types: its format says which (ADR-091).
    // A video is always one, even if an upsert defaulted its type.
    type: doc.format === 'video' ? 'video' : (doc.type ?? 'article'),
    event: objectOrNull(doc.event, (event) => ({
      startsAt: ISO(event.startsAt),
      endsAt: ISO(event.endsAt),
      venue: event.venue ?? null,
      registrationUrl: event.registrationUrl ?? null,
      closeRegistration: event.closeRegistration !== false,
    })),
    linkedPerson: idOrNull(doc.linkedPerson),
    linkedPost: idOrNull(doc.linkedPost),
    newsletter: objectOrNull(doc.newsletter, (newsletter) => ({
      issue: newsletter.issue ?? null,
      contents: Array.isArray(newsletter.contents) ? newsletter.contents : [],
    })),
    publication: objectOrNull(doc.publication, (publication) => ({
      publisher: publication.publisher ?? null,
      shareDocument: publication.shareDocument === true,
    })),
    seo: {
      ...(objectOrNull(doc.seo, (seo) => ({
        title: seo.title ?? null,
        description: seo.description ?? null,
        ogImage: idOrNull(seo.ogImage),
      })) ?? { title: null, description: null, ogImage: null }),
    },
    review: reviewOf(doc.review),
    categories: doc.categories ?? [],
    practiceAreas: idList(doc.practiceAreas),
    topics: idList(doc.topics),
    author: idOrNull(doc.author),
    authorName: typeof doc.authorName === 'string' ? doc.authorName : null,
    authorPhoto: idOrNull(doc.authorPhoto),
    coAuthors: plainList(doc.coAuthors, (coAuthor) => ({
      person: idOrNull(coAuthor.person),
      name: typeof coAuthor.name === 'string' ? coAuthor.name : null,
      photo: idOrNull(coAuthor.photo),
    })),
    coverImage: idOrNull(doc.coverImage),
    gallery: idList(doc.gallery),
    externalUrl: doc.externalUrl ?? null,
    document: idOrNull(doc.document),
    featured: doc.featured ?? false,
    showOnHome: doc.showOnHome === true,
    legacy: legacyOf(doc.legacy),
  }),
  offices: (doc) => ({
    name: doc.name,
    address: doc.address,
    hours: doc.hours,
    location: doc.location ?? null,
    directionsUrl: doc.directionsUrl ?? null,
    phone: doc.phone ?? null,
    email: doc.email ?? null,
    photo: idOrNull(doc.photo),
  }),
  'recognition-directories': (doc) => ({
    name: doc.name,
    logo: idOrNull(doc.logo),
    heroSubtitle: doc.heroSubtitle ?? null,
    heroImages: idList(doc.heroImages),
  }),
  awards: (doc) => ({
    directory: idOrNull(doc.directory),
    title: doc.title,
    year: doc.year,
    badge: idOrNull(doc.badge),
    featuredOnHome: doc.featuredOnHome ?? false,
    awardedTo: idOrNull(doc.awardedTo),
  }),
  industries: (doc) => ({ name: doc.name }),
  faqs: (doc) => ({
    question: doc.question,
    answer: doc.answer,
    showOn: Array.isArray(doc.showOn) ? doc.showOn : null,
  }),
  jobs: (doc) => ({
    title: doc.title,
    practiceArea: idOrNull(doc.practiceArea),
    description: doc.description,
    requirements: doc.requirements ?? null,
    experience: doc.experience ?? null,
    employmentType: doc.employmentType,
    workMode: doc.workMode ?? 'onsite',
    office: idOrNull(doc.office),
    closingDate: ISO(doc.closingDate),
    autoClose: doc.autoClose ?? true,
    isOpen: doc.isOpen ?? true,
    // Computed, so the Open and Closed tabs need no job to flip a flag (ADR-088).
    closed: isJobClosed({
      isOpen: doc.isOpen !== false,
      autoClose: doc.autoClose !== false,
      closingDate: dateOrNull(doc.closingDate),
    }),
    applyBy: doc.applyBy ?? 'email',
    applyEmail: doc.applyEmail ?? null,
    applySubject: doc.applySubject ?? null,
    applyUrl: doc.applyUrl ?? null,
  }),
  // Sections as stored, ids as strings (ADR-103).
  'custom-pages': (doc) => ({
    name: doc.name,
    template: doc.template ?? 'blank',
    menuPlacement: doc.menuPlacement ?? 'none',
    menuParent: doc.menuParent ?? null,
    sections: toPlainJson(doc.sections ?? []),
    seo: toPlainJson(doc.seo ?? { title: null, description: null, ogImage: null }),
  }),
  stories: (doc) => {
    const seo = (doc.seo ?? {}) as Record<string, unknown>;
    return {
      title: doc.title,
      startDate: dayOrNull(doc.startDate),
      endDate: dayOrNull(doc.endDate),
      location: textOrNull(doc.location),
      causes: idList(doc.causes),
      coverImage: idOrNull(doc.coverImage),
      summary: textOrNull(doc.summary),
      body: textOrNull(doc.body),
      gallery: plainList(doc.gallery, (photo) => ({
        image: idOrNull(photo.image),
        caption: textOrNull(photo.caption),
      })),
      videos: plainList(doc.videos, (video) => ({
        video: idOrNull(video.video),
        url: textOrNull(video.url),
        poster: idOrNull(video.poster),
        caption: textOrNull(video.caption),
      })),
      links: plainList(doc.links, (link) => ({ label: link.label, url: link.url })),
      partners: idList(doc.partners),
      impact: plainList(doc.impact, (figure) => ({ label: figure.label, value: figure.value })),
      people: idList(doc.people),
      downloads: plainList(doc.downloads, (download) => ({
        document: idOrNull(download.document),
      })),
      seo: {
        title: textOrNull(seo.title),
        description: textOrNull(seo.description),
        ogImage: idOrNull(seo.ogImage),
      },
    };
  },
  causes: (doc) => ({
    name: doc.name,
    icon: textOrNull(doc.icon),
    description: textOrNull(doc.description),
  }),
  partners: (doc) => ({
    name: doc.name,
    logo: idOrNull(doc.logo),
    website: textOrNull(doc.website),
    description: textOrNull(doc.description),
  }),
  'pro-bono': (doc) => ({
    title: doc.title,
    practiceArea: idOrNull(doc.practiceArea),
    summary: doc.summary,
    beneficiary: textOrNull(doc.beneficiary),
    year: doc.year,
  }),
};

/**
 * Which contract shape each collection serialises to.
 *
 * A mapped type rather than a union: the spec now types every operation to one
 * collection (ADR-033), so a call site that knows its collection gets the exact
 * shape back and never has to narrow.
 */
export interface AdminShapeByCollection {
  'practice-areas': PracticeAreaAdmin;
  people: PersonAdmin;
  insights: InsightAdmin;
  offices: OfficeAdmin;
  'recognition-directories': RecognitionDirectoryAdmin;
  awards: AwardAdmin;
  industries: IndustryAdmin;
  faqs: FaqAdmin;
  jobs: JobAdmin;
  'custom-pages': CustomPageAdmin;
  stories: StoryAdmin;
  causes: CauseAdmin;
  partners: PartnerAdmin;
  'pro-bono': ProBonoHighlightAdmin;
}

export function toAdminContent<C extends AdminCollection>(
  collection: C,
  doc: StoredDoc,
  expanded: Expanded
): AdminShapeByCollection[C] {
  const shaped = { ...meta(doc), ...shapers[collection](doc), _expanded: expanded };

  // The shaper for this collection produces exactly its schema; the cast says
  // which one, which only the caller's `collection` knows at compile time.
  return shaped as unknown as AdminShapeByCollection[C];
}
