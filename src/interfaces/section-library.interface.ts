import type { Types } from 'mongoose';
import type { ILink } from './common.interface.js';
import type { IMedia } from './media.interface.js';
import type { IPersonWithPhoto } from './populated.interface.js';
import type { FaqPlace } from './faq.interface.js';
import type { FORM_SECTION_KINDS, LIBRARY_SECTION_TYPES } from '../constants/enums.js';

/**
 * A stored section from the library (ADR-103). Flat, like its schema: the
 * fields present depend on `type`, which the write schema enforces. Nulls are
 * stored as given.
 */
export interface ILibrarySection {
  type: (typeof LIBRARY_SECTION_TYPES)[number];
  hidden: boolean;
  /** On a fixed page, the page section it follows; null for the end. */
  after?: string | null;
  title?: string | null;
  heading?: string | null;
  text?: string | null;
  /** Sanitised HTML. */
  body?: string | null;
  image?: Types.ObjectId | null;
  imageSide?: 'left' | 'right';
  primaryButton?: ILink | null;
  secondaryButton?: ILink | null;
  button?: ILink | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  venue?: string | null;
  dressCode?: string | null;
  items?: { time: string; title: string; text?: string | null }[];
  speakers?: ILibrarySpeaker[];
  images?: Types.ObjectId[];
  videoUrl?: string | null;
  video?: Types.ObjectId | null;
  poster?: Types.ObjectId | null;
  faqs?: Types.ObjectId[];
  logos?: { image: Types.ObjectId | null; name?: string | null; url?: string | null }[];
  kind?: (typeof FORM_SECTION_KINDS)[number];
}

export interface ILibrarySpeaker {
  person?: Types.ObjectId | null;
  name?: string | null;
  role?: string | null;
  photo?: Types.ObjectId | null;
}

/** A library section with its media populated, as the public composers read it. */
export type ILibrarySectionDoc = Omit<
  ILibrarySection,
  'image' | 'images' | 'video' | 'poster' | 'speakers' | 'logos'
> & {
  image?: IMedia | null;
  images?: (IMedia | null)[];
  video?: IMedia | null;
  poster?: IMedia | null;
  speakers?: (Omit<ILibrarySpeaker, 'photo'> & { photo?: IMedia | null })[];
  logos?: { image: IMedia | null; name?: string | null; url?: string | null }[];
};

/** What library sections embed from other collections, published only (ADR-103). */
export interface ILibraryRefs {
  people: IPersonWithPhoto[];
  faqs: { _id: Types.ObjectId; question: string; answer: string; showOn?: FaqPlace[] | null }[];
}
