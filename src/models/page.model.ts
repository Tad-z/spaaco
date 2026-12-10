import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IPage } from '../interfaces/page.interface.js';
import {
  DIRECTORY_GROUPS,
  CATEGORY_KEY_PATTERN,
  INSIGHT_CATEGORIES,
  OFFICE_LAYOUTS,
  PAGE_KEYS,
  PUBLICATION_MODES,
} from '../constants/enums.js';
import {
  heroSchema,
  iconItemSchema,
  linkSchema,
  pendingLinkSchema,
  sectionHeaderSchema,
  seoSchema,
  statSchema,
  titledBodySchema,
} from './schemas/common.schemas.js';
import { librarySectionSchema } from './schemas/section-library.schemas.js';

/**
 * One document per page key.
 *
 * Every section is declared, and `strict: 'throw'` rejects anything that is
 * not — so a typo like `hreo` fails loudly instead of being stored and
 * silently ignored. Sections are optional here because the set differs per
 * key; which ones a given key must have is decided by the Zod schema in
 * `validators/pages/<key>.validator.ts`, and checked on every write.
 */

const subSchema = { _id: false, versionKey: false } as const;

const aboutFirmSchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    paragraphs: { type: [String], default: [] },
    cta: { type: linkSchema, default: null },
  },
  subSchema
);

const videoShowcaseSchema = new Schema(
  {
    // Videos are linked, never uploaded: a YouTube, Vimeo or Cloudinary URL.
    videoUrl: { type: String, default: null, trim: true, maxlength: 2048 },
    poster: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    caption: { type: String, default: null, trim: true, maxlength: 300 },
  },
  subSchema
);

/** The badges are the awards flagged for Home, not stored here (ADR-056). */
const recognitionSectionSchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    image: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    cta: { type: pendingLinkSchema, required: true },
    // Picked on Home, in order; absent, the flagged awards (ADR-084).
    badges: { type: [{ type: Schema.Types.ObjectId, ref: 'Award' }], default: undefined },
  },
  subSchema
);

/** Hides itself once `hideAfter` passes (ADR-084). */
const eventFeatureSchema = new Schema(
  {
    flyer: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    label: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    caption: { type: String, default: null, trim: true, maxlength: 600 },
    cta: { type: linkSchema, default: null },
    hideAfter: { type: Date, default: null },
  },
  subSchema
);

// Home's own section headers carry what the editor picks there (ADR-084).
const homeSection = (extra: Record<string, unknown>): Schema =>
  new Schema(
    {
      eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
      title: { type: String, required: true, trim: true, maxlength: 200 },
      cta: { type: linkSchema, default: null },
      ...extra,
    },
    subSchema
  );

const homePracticeSectionSchema = homeSection({
  areas: { type: [{ type: Schema.Types.ObjectId, ref: 'PracticeArea' }], default: undefined },
});

const homeLeadershipSectionSchema = homeSection({
  people: { type: [{ type: Schema.Types.ObjectId, ref: 'Person' }], default: undefined },
});

const homeInsightsSectionSchema = homeSection({
  mode: { type: String, enum: [...PUBLICATION_MODES.values, null], default: undefined },
  count: { type: Number, min: 1, max: 6, default: undefined },
  // Category keys (ADR-092).
  categories: { type: [{ type: String, match: CATEGORY_KEY_PATTERN }], default: undefined },
  pinned: { type: [{ type: Schema.Types.ObjectId, ref: 'Insight' }], default: undefined },
});

const whyChooseUsSchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    points: { type: [iconItemSchema], default: [] },
    image: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
  },
  subSchema
);

// How an About section appears in the About Us menu (ADR-085).
const aboutMenu = {
  menuName: { type: String, default: undefined, trim: true, maxlength: 60 },
  showInMenu: { type: Boolean, default: undefined },
};

const profileDownloadSchema = new Schema(
  {
    leadText: { type: String, required: true, trim: true, maxlength: 300 },
    linkLabel: { type: String, required: true, trim: true, maxlength: 60 },
    // A media record of kind `document`: the firm profile PDF (ADR-053).
    document: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
  },
  subSchema
);

const storySchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    paragraphs: { type: [String], default: [] },
    quote: { type: String, default: null, trim: true, maxlength: 600 },
    quotePerson: { type: Schema.Types.ObjectId, ref: 'Person', default: null },
    profileDownload: { type: profileDownloadSchema, default: null },
    ...aboutMenu,
  },
  subSchema
);

const statsSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    items: { type: [statSchema], default: [] },
    ...aboutMenu,
  },
  subSchema
);

const missionSectionSchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    image: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    items: { type: [titledBodySchema], default: [] },
    ...aboutMenu,
  },
  subSchema
);

const principlesSchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    image: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    items: { type: [iconItemSchema], default: [] },
    ...aboutMenu,
  },
  subSchema
);

// The rows are the recognition directories, composed at read time (ADR-056).
const awardsListSchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    paragraph: { type: String, default: null, trim: true, maxlength: 1000 },
    image: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    ...aboutMenu,
  },
  subSchema
);

const csrBannerSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    images: [{ type: Schema.Types.ObjectId, ref: 'Media' }],
    cta: { type: linkSchema, default: null },
  },
  subSchema
);

const emptyStateSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, maxlength: 4000 },
    ctaLabel: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
  },
  subSchema
);

const jobsSectionSchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    cta: { type: linkSchema, default: null },
    emptyState: { type: emptyStateSchema, default: null },
  },
  subSchema
);

// The People directory: its header, its groups in order and the card options (ADR-087).
const peopleDirectorySchema = new Schema(
  {
    eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    cta: { type: linkSchema, default: null },
    groups: {
      type: [
        new Schema(
          {
            value: { type: String, required: true, enum: DIRECTORY_GROUPS },
            label: { type: String, required: true, trim: true, maxlength: 60 },
          },
          subSchema
        ),
      ],
      default: undefined,
    },
    card: {
      type: new Schema(
        {
          showTitle: { type: Boolean, default: true },
          showPracticeAreas: { type: Boolean, default: true },
        },
        subSchema
      ),
      default: null,
    },
  },
  subSchema
);

// How Our Offices shows the offices, and its general contacts (ADR-101).
const officesSectionSchema = new Schema(
  {
    layout: { type: String, enum: OFFICE_LAYOUTS, default: 'cards' },
    showMap: { type: Boolean, default: true },
    showHours: { type: Boolean, default: true },
    showPhoto: { type: Boolean, default: false },
  },
  subSchema
);

const contactsSectionSchema = new Schema(
  { contacts: { type: [{ type: String, trim: true, maxlength: 40 }], default: [] } },
  subSchema
);

const directoryPageSchema = new Schema(
  {
    awardsEyebrow: { type: String, required: true, trim: true, maxlength: 160 },
    primaryCta: { type: linkSchema, default: null },
    secondaryCta: { type: linkSchema, default: null },
  },
  subSchema
);

// One stand-in cover per insight category, shown on any insight that has no
// cover of its own (ADR-063).
const categoryCoversSchema = new Schema(
  Object.fromEntries(
    INSIGHT_CATEGORIES.values.map((category) => [
      category,
      { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    ])
  ),
  subSchema
);

// The Insights featured carousel and listing settings (ADR-094).
const featuredCarouselSchema = new Schema(
  {
    mode: { type: String, required: true, enum: ['pick', 'latest'] },
    posts: { type: [{ type: Schema.Types.ObjectId, ref: 'Insight' }], default: [] },
  },
  subSchema
);

const listingSchema = new Schema(
  {
    pageSize: { type: Number, required: true, min: 3, max: 48 },
    filters: {
      category: { type: Boolean, default: true },
      practiceArea: { type: Boolean, default: true },
      search: { type: Boolean, default: true },
    },
  },
  subSchema
);

// Responsible Business (ADR-123).
const impactSummarySchema = new Schema(
  { measures: { type: [{ type: String, trim: true, maxlength: 80 }], default: [] } },
  subSchema
);

const featuredStorySchema = new Schema(
  {
    story: { type: Schema.Types.ObjectId, ref: 'Story', default: null },
    showOnHome: { type: Boolean, required: true, default: false },
  },
  subSchema
);

const partnerWithUsSchema = new Schema(
  {
    headline: { type: String, required: true, trim: true, maxlength: 200 },
    text: { type: String, default: null, trim: true, maxlength: 1000 },
    cta: { type: linkSchema, default: null },
  },
  subSchema
);

// The order and visibility of the page's sections (ADR-078).
const layoutItemSchema = new Schema(
  {
    section: { type: String, required: true, maxlength: 60 },
    hidden: { type: Boolean, required: true, default: false },
  },
  subSchema
);

const pageSchema = new Schema<IPage>(
  {
    key: { type: String, required: true, unique: true, enum: PAGE_KEYS.values },
    // Null on the pages that open without a banner: insights, recognition,
    // responsible-business.
    hero: { type: heroSchema, default: null },
    seo: { type: seoSchema, default: () => ({}) },

    // home
    aboutFirm: { type: aboutFirmSchema, default: null },
    eventFeature: { type: eventFeatureSchema, default: null },
    videoShowcase: { type: videoShowcaseSchema, default: null },
    recognitionSection: { type: recognitionSectionSchema, default: null },
    practiceSection: { type: homePracticeSectionSchema, default: null },
    leadershipSection: { type: homeLeadershipSectionSchema, default: null },
    whyChooseUs: { type: whyChooseUsSchema, default: null },
    insightsSection: { type: homeInsightsSectionSchema, default: null },

    // about
    story: { type: storySchema, default: null },
    stats: { type: statsSchema, default: null },
    missionSection: { type: missionSectionSchema, default: null },
    principles: { type: principlesSchema, default: null },
    awardsList: { type: awardsListSchema, default: null },

    // practice-areas
    gridSection: { type: sectionHeaderSchema, default: null },
    csrBanner: { type: csrBannerSchema, default: null },

    // people, insights, careers
    directorySection: { type: peopleDirectorySchema, default: null },
    listingSection: { type: sectionHeaderSchema, default: null },
    categoryCovers: { type: categoryCoversSchema, default: null },
    featuredCarousel: { type: featuredCarouselSchema, default: undefined },
    listing: { type: listingSchema, default: undefined },
    jobsSection: { type: jobsSectionSchema, default: null },

    // offices
    officesSection: { type: officesSectionSchema, default: undefined },
    contactsSection: { type: contactsSectionSchema, default: undefined },

    // recognition
    directoryPage: { type: directoryPageSchema, default: null },

    // responsible-business
    title: { type: String, default: null, trim: true, maxlength: 200 },
    images: [{ type: Schema.Types.ObjectId, ref: 'Media' }],
    backLink: { type: linkSchema, default: null },
    intro: { type: String, default: null, trim: true, maxlength: 600 },
    impactSummary: { type: impactSummarySchema, default: null },
    featuredStory: { type: featuredStorySchema, default: null },
    partnerWithUs: { type: partnerWithUsSchema, default: null },

    // Sections from the library, each after one of the page's own (ADR-103).
    sections: { type: [librarySectionSchema], default: undefined },

    // Absent on a page saved before layouts: read as the default (ADR-078).
    layout: { type: [layoutItemSchema], default: undefined },

    revision: { type: Number, default: 0 },
  },
  { timestamps: true, strict: 'throw' }
);

pageSchema.pre('save', function (next) {
  if (!this.isNew) this.revision += 1;
  next();
});

pageSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    const { _id, __v, ...rest } = ret;
    return { ...rest, id: _id.toHexString() };
  },
});

export const Page: Model<IPage> = model<IPage>('Page', pageSchema);
