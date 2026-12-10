import type { Link, LibrarySection } from '../types/api.js';
import type { ILink } from '../interfaces/common.interface.js';
import type { ILibraryRefs, ILibrarySectionDoc } from '../interfaces/section-library.interface.js';
import { toGallery, toNullableImage, toNullableVideo } from './image.serializer.js';
import { toSummary as personSummary } from './person.serializer.js';
import { toFaq } from './faq.serializer.js';

/**
 * The section library, as served (ADR-103): shown sections only, in order,
 * with the people and FAQs they pick resolved to live ones.
 */

const link = (value: ILink | null | undefined): Link | null =>
  value ? { label: value.label, href: value.href, kind: value.kind } : null;

const str = (value: string | null | undefined): string | null => value ?? null;
const iso = (value: Date | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

function toSection(section: ILibrarySectionDoc, refs: ILibraryRefs): LibrarySection | null {
  const after = str(section.after);

  switch (section.type) {
    case 'hero':
      return {
        type: 'hero',
        after,
        title: section.title ?? '',
        text: str(section.text),
        image: toNullableImage(section.image),
        primaryButton: link(section.primaryButton),
        secondaryButton: link(section.secondaryButton),
      };
    case 'text':
      return { type: 'text', after, heading: str(section.heading), body: section.body ?? '' };
    case 'imageText':
      return {
        type: 'imageText',
        after,
        heading: str(section.heading),
        body: section.body ?? '',
        image: toNullableImage(section.image),
        imageSide: section.imageSide ?? 'left',
      };
    case 'eventDetails':
      return {
        type: 'eventDetails',
        after,
        startsAt: iso(section.startsAt),
        endsAt: iso(section.endsAt),
        venue: str(section.venue),
        dressCode: str(section.dressCode),
        button: link(section.button),
      };
    case 'agenda':
      return {
        type: 'agenda',
        after,
        heading: str(section.heading),
        items: (section.items ?? []).map((item) => ({
          time: item.time,
          title: item.title,
          text: str(item.text),
        })),
      };
    case 'speakers': {
      const people = new Map(refs.people.map((person) => [person._id.toString(), person]));
      return {
        type: 'speakers',
        after,
        heading: str(section.heading),
        // A speaker whose profile is not live, with no name of their own, drops out.
        speakers: (section.speakers ?? []).flatMap((speaker) => {
          const person = speaker.person ? people.get(speaker.person.toString()) : undefined;
          if (!person && !speaker.name) return [];
          return [
            {
              person: person ? personSummary(person) : null,
              name: str(speaker.name),
              role: str(speaker.role),
              photo: toNullableImage(speaker.photo),
            },
          ];
        }),
      };
    }
    case 'gallery':
      return {
        type: 'gallery',
        after,
        heading: str(section.heading),
        text: str(section.text),
        items: toGallery(section.images),
      };
    case 'video':
      return {
        type: 'video',
        after,
        title: str(section.title),
        text: str(section.text),
        videoUrl: str(section.videoUrl),
        video: toNullableVideo(section.video),
        poster: toNullableImage(section.poster),
      };
    case 'faqs': {
      const faqs = new Map(refs.faqs.map((faq) => [faq._id.toString(), faq]));
      return {
        type: 'faqs',
        after,
        heading: str(section.heading),
        faqs: (section.faqs ?? []).flatMap((id) => {
          const faq = faqs.get(id.toString());
          return faq ? [toFaq(faq)] : [];
        }),
      };
    }
    case 'cta':
      return {
        type: 'cta',
        after,
        title: section.title ?? '',
        text: str(section.text),
        button: link(section.button),
      };
    case 'logos':
      return {
        type: 'logos',
        after,
        heading: str(section.heading),
        logos: (section.logos ?? []).map((logo) => ({
          image: toNullableImage(logo.image),
          name: str(logo.name),
          url: str(logo.url),
        })),
      };
    case 'form':
      return {
        type: 'form',
        after,
        kind: section.kind ?? 'signup',
        heading: str(section.heading),
        text: str(section.text),
      };
    default:
      return null;
  }
}

export function toLibrarySections(
  sections: readonly ILibrarySectionDoc[] | undefined,
  refs: ILibraryRefs
): LibrarySection[] {
  return (sections ?? []).flatMap((section) => {
    if (section.hidden) return [];
    const served = toSection(section, refs);
    return served ? [served] : [];
  });
}
