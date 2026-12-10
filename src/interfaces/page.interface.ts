import type { Types } from 'mongoose';
import type {
  IHero,
  IIconItem,
  ILink,
  IPendingLink,
  ISectionHeader,
  ISeo,
  IStat,
  ITitledBody,
} from './common.interface.js';
import type { InsightCategory, PageKey } from '../types/api.js';
import type { ILibrarySection } from './section-library.interface.js';
import type { DIRECTORY_GROUPS, OFFICE_LAYOUTS, PublicationMode } from '../constants/enums.js';

/**
 * Page documents: one per key, each with its own fixed set of sections.
 *
 * Not a block builder (ADR-004). The designs are settled, so every section is
 * declared and validated, and editors change content rather than layout. The
 * per-key Zod schemas in `validators/pages/` are what enforce which sections a
 * given key may carry.
 */

/** One entry of a page's layout (ADR-078). */
export interface IPageLayoutItem {
  section: string;
  hidden: boolean;
}

export interface IHomeAboutFirm {
  eyebrow?: string | null;
  title: string;
  paragraphs: string[];
  cta?: ILink | null;
}

export interface IHomeVideoShowcase {
  videoUrl?: string | null;
  poster?: Types.ObjectId | null;
  caption?: string | null;
}

/**
 * The Home Recognition band. Its badges are the awards picked here, in order;
 * absent, the awards flagged for Home (ADR-084).
 */
export interface IHomeRecognitionSection {
  eyebrow?: string | null;
  title: string;
  image?: Types.ObjectId | null;
  cta: IPendingLink;
  badges?: Types.ObjectId[] | null;
}

/** The Home event card, hidden by itself once `hideAfter` passes (ADR-084). */
export interface IHomeEventFeature {
  flyer?: Types.ObjectId | null;
  label?: string | null;
  title: string;
  caption?: string | null;
  cta?: ILink | null;
  hideAfter?: Date | null;
}

/** Home's practice-area tabs, picked and ordered; absent, the flagged areas (ADR-084). */
export interface IHomePracticeSection extends ISectionHeader {
  areas?: Types.ObjectId[] | null;
}

/** Home's Our People row, picked and ordered; absent, the flagged people (ADR-084). */
export interface IHomeLeadershipSection extends ISectionHeader {
  people?: Types.ObjectId[] | null;
}

/** Home's Recent Publications: the latest posts, or pinned ones (ADR-084). */
export interface IHomeInsightsSection extends ISectionHeader {
  mode?: PublicationMode | null;
  count?: number | null;
  /** Latest mode: only these categories; empty means every listed category. */
  categories?: InsightCategory[];
  /** Pick mode: these posts, in order. */
  pinned?: Types.ObjectId[];
}

export interface IHomeWhyChooseUs {
  eyebrow?: string | null;
  title: string;
  text: string;
  points: IIconItem[];
  image?: Types.ObjectId | null;
}

/** "…download a copy of our profile here", where `linkLabel` is the linked word. */
export interface IAboutProfileDownload {
  leadText: string;
  linkLabel: string;
  /** A media record of `kind: document`. */
  document?: Types.ObjectId | null;
}

/** How an About section appears in the About Us menu (ADR-085). Unset: the default. */
export interface IAboutMenuEntry {
  menuName?: string | null;
  showInMenu?: boolean | null;
}

export interface IAboutStory extends IAboutMenuEntry {
  eyebrow?: string | null;
  title: string;
  paragraphs: string[];
  quote?: string | null;
  quotePerson?: Types.ObjectId | null;
  profileDownload?: IAboutProfileDownload | null;
}

export interface IAboutStats extends IAboutMenuEntry {
  title: string;
  items: IStat[];
}

export interface IAboutMissionSection extends IAboutMenuEntry {
  eyebrow?: string | null;
  title: string;
  image?: Types.ObjectId | null;
  /** Bodies are sanitised HTML. */
  items: ITitledBody[];
}

export interface IAboutPrinciples extends IAboutMenuEntry {
  eyebrow?: string | null;
  title: string;
  image?: Types.ObjectId | null;
  items: IIconItem[];
}

/** The rows are the recognition directories, not stored here. */
export interface IAboutAwardsList extends IAboutMenuEntry {
  eyebrow?: string | null;
  title: string;
  paragraph?: string | null;
  image?: Types.ObjectId | null;
}

export interface ICsrBanner {
  title: string;
  text: string;
  images: Types.ObjectId[];
  cta?: ILink | null;
}

/** Shown in place of the job cards when nothing is open. */
export interface ICareersEmptyState {
  title: string;
  /** Sanitised HTML. */
  body: string;
  ctaLabel: string;
  /** Where the Send your CV button writes to (ADR-088). */
  email?: string | null;
}

export interface ICareersJobsSection {
  eyebrow?: string | null;
  title: string;
  cta?: ILink | null;
  emptyState?: ICareersEmptyState | null;
}

/** A directory group's tab, in the firm's order and words (ADR-087). */
export interface IPeopleDirectoryGroup {
  value: (typeof DIRECTORY_GROUPS)[number];
  label: string;
}

/** What each person card shows (ADR-087). */
export interface IPeopleDirectoryCard {
  showTitle: boolean;
  showPracticeAreas: boolean;
}

/** The People directory band. Absent groups and card mean the defaults. */
export interface IPeopleDirectorySection extends ISectionHeader {
  groups?: IPeopleDirectoryGroup[] | null;
  card?: IPeopleDirectoryCard | null;
}

/** What every recognition directory page shares. */
export interface IRecognitionDirectoryLabels {
  awardsEyebrow: string;
  primaryCta?: ILink | null;
  secondaryCta?: ILink | null;
}

/** How Our Offices shows the offices (ADR-101). */
export interface IOfficesSection {
  layout: (typeof OFFICE_LAYOUTS)[number];
  showMap: boolean;
  showHours: boolean;
  showPhoto: boolean;
}

/** Our Offices' general contacts: keys into the settings contact directory (ADR-101). */
export interface IContactsSection {
  contacts: string[];
}

/**
 * One stored page. Every section is optional at the Mongoose level because the
 * set differs by key; the per-key Zod schema decides which are required.
 */
export interface IPage {
  key: PageKey;
  /** Null on the pages that open without a banner: insights, recognition, responsible-business. */
  hero?: IHero | null;
  seo: ISeo;

  // home
  aboutFirm?: IHomeAboutFirm | null;
  eventFeature?: IHomeEventFeature | null;
  videoShowcase?: IHomeVideoShowcase | null;
  recognitionSection?: IHomeRecognitionSection | null;
  practiceSection?: IHomePracticeSection | null;
  leadershipSection?: IHomeLeadershipSection | null;
  whyChooseUs?: IHomeWhyChooseUs | null;
  insightsSection?: IHomeInsightsSection | null;

  // about
  story?: IAboutStory | null;
  stats?: IAboutStats | null;
  missionSection?: IAboutMissionSection | null;
  principles?: IAboutPrinciples | null;
  awardsList?: IAboutAwardsList | null;

  // practice-areas
  gridSection?: ISectionHeader | null;
  csrBanner?: ICsrBanner | null;

  // people, insights, careers
  directorySection?: IPeopleDirectorySection | null;
  listingSection?: ISectionHeader | null;
  /** insights: each category's stand-in cover, a Media id (ADR-063). */
  categoryCovers?: Partial<Record<InsightCategory, Types.ObjectId | null>> | null;
  /** insights: picked posts or the latest three (ADR-094). */
  featuredCarousel?: { mode: 'pick' | 'latest'; posts: Types.ObjectId[] } | null;
  /** insights: page size and which filters show (ADR-094). */
  listing?: {
    pageSize: number;
    filters: { category: boolean; practiceArea: boolean; search: boolean };
  } | null;
  jobsSection?: ICareersJobsSection | null;

  // offices
  officesSection?: IOfficesSection | null;
  contactsSection?: IContactsSection | null;

  // recognition
  directoryPage?: IRecognitionDirectoryLabels | null;

  // responsible-business
  title?: string | null;
  images?: Types.ObjectId[];
  backLink?: ILink | null;
  /** The page header's intro (ADR-123). */
  intro?: string | null;
  /** The impact stat cards: labels whose figures are totalled from the stories. */
  impactSummary?: { measures: string[] } | null;
  /** The story leading the page, and whether Home shows it too. */
  featuredStory?: { story?: Types.ObjectId | null; showOnHome: boolean } | null;
  partnerWithUs?: { headline: string; text?: string | null; cta?: ILink | null } | null;

  /** Sections from the library, each after one of the page's own (ADR-103). */
  sections?: ILibrarySection[];

  /** The sections' order and visibility; absent means the default (ADR-078). */
  layout?: IPageLayoutItem[];

  /** Optimistic-locking counter (ADR-015). */
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}
