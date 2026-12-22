import type {
  Cause,
  CauseRef,
  Document,
  Image,
  Partner,
  ProBonoHighlight,
  StoryCard,
  StoryDetail,
} from '../types/api.js';
import type {
  ICauseDoc,
  IPartnerDoc,
  IProBonoDoc,
  IStoryCardDoc,
  IStoryDetailDoc,
} from '../interfaces/populated.interface.js';
import { toNullableDocument, toNullableImage, toNullableVideo } from './image.serializer.js';
import { toSummary as personSummary } from './person.serializer.js';
import { toLink as practiceAreaLink } from './practice-area.serializer.js';

/** Responsible Business: stories, causes, partners and pro bono highlights (ADR-121, ADR-122). */

const day = (value: Date | null | undefined): string | null =>
  value instanceof Date ? value.toISOString().slice(0, 10) : null;

export const toCauseRef = (cause: ICauseDoc): CauseRef => ({ slug: cause.slug, name: cause.name });

export const toCause = (cause: ICauseDoc): Cause => ({
  slug: cause.slug,
  name: cause.name,
  icon: cause.icon ?? null,
  description: cause.description ?? null,
});

export const toPartner = (partner: IPartnerDoc): Partner => ({
  slug: partner.slug,
  name: partner.name,
  logo: toNullableImage(partner.logo),
  website: partner.website ?? null,
  description: partner.description ?? null,
});

export const toProBono = (highlight: IProBonoDoc): ProBonoHighlight => ({
  title: highlight.title,
  practiceArea: highlight.practiceArea ? practiceAreaLink(highlight.practiceArea) : null,
  summary: highlight.summary,
  beneficiary: highlight.beneficiary ?? null,
  year: highlight.year,
});

/** What a card reads; a detail document has the same fields. */
type StoryCardSource = Pick<
  IStoryCardDoc,
  | 'slug'
  | 'title'
  | 'startDate'
  | 'endDate'
  | 'location'
  | 'summary'
  | 'coverImage'
  | 'gallery'
  | 'causes'
>;

/**
 * The story's own chosen cover or, when none is set, its first gallery photo
 * still in the library (ADR-121, ADR-157). Cards load only the first photo.
 */
const coverOf = (story: StoryCardSource): Image | null =>
  toNullableImage(story.coverImage) ??
  story.gallery.map((photo) => toNullableImage(photo.image)).find((image) => image !== null) ??
  null;

export function toStoryCard(story: StoryCardSource): StoryCard {
  return {
    slug: story.slug,
    title: story.title,
    startDate: day(story.startDate),
    endDate: day(story.endDate),
    location: story.location ?? null,
    summary: story.summary ?? null,
    cover: coverOf(story),
    // A draft cause is dropped by the populate, leaving null in the array.
    causes: story.causes.filter(Boolean).map(toCauseRef),
  };
}

export function toStoryDetail(story: IStoryDetailDoc): StoryDetail {
  const seo = story.seo ?? {};

  return {
    ...toStoryCard(story),
    body: story.body ?? null,
    gallery: story.gallery.flatMap((photo) => {
      const image = toNullableImage(photo.image);
      return image ? [{ image, caption: photo.caption ?? null }] : [];
    }),
    videos: story.videos.flatMap((item) => {
      const video = toNullableVideo(item.video);
      const url = item.url ?? null;
      if (video === null && url === null) return [];
      return [{ video, url, poster: toNullableImage(item.poster), caption: item.caption ?? null }];
    }),
    links: story.links.map((link) => ({ label: link.label, url: link.url })),
    partners: story.partners.filter(Boolean).map(toPartner),
    impact: story.impact.map((figure) => ({ label: figure.label, value: figure.value })),
    people: story.people.filter(Boolean).map(personSummary),
    downloads: story.downloads
      .map((download) => toNullableDocument(download.document))
      .filter((document): document is Document => document !== null),
    seo: {
      title: seo.title ?? null,
      description: seo.description ?? null,
      ogImage: toNullableImage(seo.ogImage),
    },
  };
}
