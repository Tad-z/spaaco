import type { Types } from 'mongoose';
import type { IMedia } from './media.interface.js';
import type { IPerson, IPersonPublication } from './person.interface.js';
import type { IPracticeArea } from './practice-area.interface.js';
import type { IInsight } from './insight.interface.js';
import type { IOffice } from './office.interface.js';
import type { IJob } from './job.interface.js';
import type { IIndustry } from './industry.interface.js';
import type { IRecognitionDirectory } from './recognition-directory.interface.js';
import type { IAward } from './award.interface.js';
import type { IPage } from './page.interface.js';
import type { IContactEntry } from './settings.interface.js';
import type { ILibraryRefs, ILibrarySectionDoc } from './section-library.interface.js';
import type { IHeroSlide, ISeo } from './common.interface.js';
import type { IStory, IStoryDownload, IStoryPhoto, IStoryVideo } from './story.interface.js';
import type { ICause } from './cause.interface.js';
import type { IPartner } from './partner.interface.js';
import type { IProBonoHighlight } from './pro-bono-highlight.interface.js';

/**
 * Documents as they look once their references are populated.
 *
 * These live in `interfaces/` rather than beside a query because both services
 * and serializers need them: a service produces them, a serializer consumes
 * them, and neither layer may import the other.
 */

/** Just enough of a practice area for a chip, a link or a filter option. */
export type IPracticeAreaRefDoc = Pick<IPracticeArea, 'slug' | 'title' | 'shortLabel'> & {
  _id: Types.ObjectId;
};

export type IPracticeAreaWithImage = Omit<IPracticeArea, 'image'> & {
  _id: Types.ObjectId;
  image: IMedia | null;
};

/**
 * A person as every card renders them, front and back: the photo, and the
 * practice-area chips (ADR-052). Drafts are already filtered out of both.
 */
export type IPersonWithPhoto = Omit<IPerson, 'photo' | 'practiceAreas' | 'primaryPracticeArea'> & {
  _id: Types.ObjectId;
  photo: IMedia | null;
  practiceAreas: IPracticeAreaRefDoc[];
  primaryPracticeArea: IPracticeAreaRefDoc | null;
};

export type IIndustryDoc = IIndustry & { _id: Types.ObjectId };

export type IPracticeAreaDetailDoc = Omit<
  IPracticeArea,
  'image' | 'heroImages' | 'industries' | 'lead' | 'keyContacts'
> & {
  _id: Types.ObjectId;
  image: IMedia | null;
  heroImages: IMedia[];
  industries: IIndustryDoc[];
  lead: IPersonWithPhoto | null;
  keyContacts?: IPersonWithPhoto[];
};

export type IPersonDetailDoc = Omit<IPersonWithPhoto, 'office' | 'publications'> & {
  office: (IOffice & { _id: Types.ObjectId }) | null;
  /** A link to a draft insight populates as null, so the title shows unlinked. */
  publications: (Omit<IPersonPublication, 'insight' | 'document'> & {
    insight?: { slug: string } | null;
    /** The optional PDF (ADR-087). */
    document?: IMedia | null;
  })[];
};

/** Another post, as a link to it (ADR-091). */
export interface IInsightRefDoc {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  type?: IInsight['type'];
  format: IInsight['format'];
}

export type IInsightDoc = Omit<
  IInsight,
  | 'coverImage'
  | 'document'
  | 'practiceAreas'
  | 'author'
  | 'authorPhoto'
  | 'coAuthors'
  | 'gallery'
  | 'linkedPerson'
  | 'linkedPost'
  | 'seo'
  | 'topics'
> & {
  _id: Types.ObjectId;
  /** Populated with slug and name (ADR-155); a deleted topic populates to null. */
  topics?: ({ slug: string; name: string } | null)[];
  /** Populated only on the detail read (ADR-091): an announcement's profile card. */
  linkedPerson?: IPersonWithPhoto | null;
  /** Populated only on the detail read; null when the post is not live. */
  linkedPost?: IInsightRefDoc | null;
  /** The categories' current names, attached by the service (ADR-092). */
  categoryLabels?: string[];
  /** Live posts linking to this one; loaded only on the detail read. */
  linkedFrom?: IInsightRefDoc[];
  seo?: { title?: string | null; description?: string | null; ogImage?: IMedia | null } | null;
  coverImage: IMedia | null;
  /** Populated only on the detail read (ADR-072). */
  gallery?: (IMedia | null)[];
  /** The named writer's photo (ADR-064). */
  authorPhoto?: IMedia | null;
  /**
   * Populated only on the detail read. A draft attorney's reference populates
   * to null and is dropped by the serializer.
   */
  coAuthors?: { person?: IPersonWithPhoto | null; name?: string | null; photo?: IMedia | null }[];
  /** Populated only on the detail read, where the "Read Article" link needs it. */
  document?: IMedia | null;
  practiceAreas: (IPracticeArea & { _id: Types.ObjectId })[];
  /** Null means the firm is the author, not that the reference is missing. */
  author: IPersonWithPhoto | null;
};

export type IOfficeDoc = IOffice & { _id: Types.ObjectId };

/** An office with its photo populated: Our Offices and `/offices` (ADR-101). */
export type IOfficeWithPhoto = Omit<IOffice, 'photo'> & {
  _id: Types.ObjectId;
  photo?: IMedia | null;
};

export type IJobDoc = Omit<IJob, 'practiceArea' | 'office'> & {
  _id: Types.ObjectId;
  practiceArea: (IPracticeArea & { _id: Types.ObjectId }) | null;
  office: IOfficeDoc | null;
};

export type IRecognitionDirectoryDoc = Omit<IRecognitionDirectory, 'logo' | 'heroImages'> & {
  _id: Types.ObjectId;
  logo: IMedia | null;
  heroImages: IMedia[];
};

/** A directory as a list shows it: a row on About, a tile in "Recognized By". */
export type IRecognitionDirectoryListDoc = Pick<
  IRecognitionDirectoryDoc,
  '_id' | 'name' | 'slug' | 'logo'
>;

export type IAwardDoc = Omit<IAward, 'badge' | 'directory' | 'awardedTo'> & {
  _id: Types.ObjectId;
  badge: IMedia | null;
  /** Populated with the person's name and slug; null for the firm or a person not live. */
  awardedTo?: Pick<
    IPerson,
    'honorific' | 'firstName' | 'lastName' | 'postNominals' | 'slug'
  > | null;
  /** Null when the directory is a draft: such an award is dropped, never shown. */
  directory: Pick<IRecognitionDirectory, 'name' | 'slug'> | null;
};

type WithImage<T> = Omit<T, 'image'> & { image?: IMedia | null };
type WithImages<T> = Omit<T, 'images'> & { images?: IMedia[] };

/** A page document with every media and person reference populated. */
export interface IPageDoc extends Omit<
  IPage,
  | 'hero'
  | 'eventFeature'
  | 'seo'
  | 'videoShowcase'
  | 'recognitionSection'
  | 'whyChooseUs'
  | 'story'
  | 'missionSection'
  | 'principles'
  | 'awardsList'
  | 'csrBanner'
  | 'images'
  | 'sections'
> {
  _id: Types.ObjectId;
  sections?: ILibrarySectionDoc[];
  hero?:
    | (Omit<WithImages<NonNullable<IPage['hero']>>, 'slides'> & {
        slides?: (Omit<IHeroSlide, 'image'> & { image?: IMedia | null })[];
      })
    | null;
  eventFeature?:
    (Omit<NonNullable<IPage['eventFeature']>, 'flyer'> & { flyer?: IMedia | null }) | null;
  seo: Omit<IPage['seo'], 'ogImage'> & { ogImage?: IMedia | null };
  videoShowcase?:
    (Omit<NonNullable<IPage['videoShowcase']>, 'poster'> & { poster?: IMedia | null }) | null;
  recognitionSection?: WithImage<NonNullable<IPage['recognitionSection']>> | null;
  whyChooseUs?: WithImage<NonNullable<IPage['whyChooseUs']>> | null;
  story?:
    | (Omit<NonNullable<IPage['story']>, 'quotePerson' | 'profileDownload'> & {
        quotePerson?: IPersonWithPhoto | null;
        profileDownload?:
          | (Omit<NonNullable<NonNullable<IPage['story']>['profileDownload']>, 'document'> & {
              document?: IMedia | null;
            })
          | null;
      })
    | null;
  missionSection?: WithImage<NonNullable<IPage['missionSection']>> | null;
  principles?: WithImage<NonNullable<IPage['principles']>> | null;
  awardsList?: WithImage<NonNullable<IPage['awardsList']>> | null;
  csrBanner?: WithImages<NonNullable<IPage['csrBanner']>> | null;
  images?: IMedia[];
}

/**
 * Everything a composed page needs, already loaded.
 *
 * Only the collections a given key renders are populated; the rest are empty,
 * because paying for every collection query to serve the FAQ page would be
 * wasteful on every request.
 */
export interface IPageSources {
  page: IPageDoc;
  practiceAreas: IPracticeAreaWithImage[];
  /** Every published area, for the People and Insights "Practice Area" dropdowns. */
  filterAreas: IPracticeAreaRefDoc[];
  leadership: IPersonWithPhoto[];
  insights: IInsightDoc[];
  /** Home: the next live event post ticked "Show in Events on Home" (ADR-133). */
  upcomingEvent: IInsightDoc | null;
  /** The Insights page's category tabs, in menu order (ADR-092). */
  categories: { key: string; name: string }[];
  /** The awards flagged for Home, in order. */
  awards: IAwardDoc[];
  /** Every published recognition directory, in order: the About awards list. */
  directories: IRecognitionDirectoryListDoc[];
  offices: IOfficeWithPhoto[];
  /** The settings contact directory, for Our Offices' general contacts (ADR-101). */
  contactDirectory: IContactEntry[];
  jobs: IJobDoc[];
  /** The live people and FAQs the page's library sections pick (ADR-103). */
  library: ILibraryRefs;
  counts: { officeCount: number; practiceAreaCount: number };
  /** Responsible Business only: what its sections list (ADR-123). */
  responsibleBusiness?: IResponsibleBusinessSources;
  /** Home only: the featured story, when it is to show on Home (ADR-123). */
  homeStory?: IStoryCardDoc | null;
  /** When the page is composed: what dated content (slides, the event card) is shown against. */
  now: Date;
}

/** A cause as a chip or a filter. */
export type ICauseDoc = ICause & { _id: Types.ObjectId };

export type IPartnerDoc = Omit<IPartner, 'logo'> & { _id: Types.ObjectId; logo: IMedia | null };

export type IProBonoDoc = Omit<IProBonoHighlight, 'practiceArea'> & {
  _id: Types.ObjectId;
  practiceArea: IPracticeAreaRefDoc | null;
};

/** A story as a card renders it: the cover (or its first photo) and its causes. */
export type IStoryCardDoc = Omit<IStory, 'causes' | 'coverImage' | 'gallery'> & {
  _id: Types.ObjectId;
  causes: ICauseDoc[];
  coverImage: IMedia | null;
  gallery: (Omit<IStoryPhoto, 'image'> & { image: IMedia | null })[];
};

/** A story with every section populated, drafts filtered out of its references. */
export type IStoryDetailDoc = Omit<
  IStoryCardDoc,
  'videos' | 'partners' | 'people' | 'downloads' | 'seo'
> & {
  videos: (Omit<IStoryVideo, 'video' | 'poster'> & {
    video: IMedia | null;
    poster: IMedia | null;
  })[];
  partners: IPartnerDoc[];
  people: IPersonWithPhoto[];
  downloads: (Omit<IStoryDownload, 'document'> & { document: IMedia | null })[];
  seo?: (Omit<ISeo, 'ogImage'> & { ogImage?: IMedia | null }) | null;
};

/** What the Responsible Business landing lists besides its own fields (ADR-123). */
export interface IResponsibleBusinessSources {
  featuredStory: IStoryCardDoc | null;
  causes: ICauseDoc[];
  partners: IPartnerDoc[];
  proBono: IProBonoDoc[];
  /** One per impact measure, in the page's order, summed over live stories. */
  impactTotals: { label: string; total: number }[];
}
