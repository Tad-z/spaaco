import { z } from 'zod';
import type { ZodTypeAny } from 'zod';
import {
  CUSTOM_PAGE_TEMPLATES,
  EMPLOYMENT_TYPES,
  FAQ_PLACES,
  INSIGHT_FORMATS,
  INSIGHT_TYPES,
  JOB_APPLY_BY,
  formatForType,
  LEGACY_SOURCES,
  MENU_PLACEMENTS,
  PERSON_ROLES,
  WORK_MODES,
} from '../constants/enums.js';
import {
  mediaIdList,
  objectId,
  objectIdRef,
  pagination,
  richText as richTextOf,
  safeUrl,
  seo,
  seoBasic,
  slug,
} from './common.validator.js';
import { categoryKey } from './insight-category.validator.js';
import { findClientName } from '../helpers/client-name.helper.js';
import type { InsightFormat, InsightType } from '../types/api.js';
import { librarySections } from './section-library.validator.js';
import { ADMIN_COLLECTIONS } from '../constants/content-collections.js';
import type { AdminCollection } from '../constants/content-collections.js';

/**
 * Write schemas for the content collections.
 *
 * Rich text is sanitised here, as part of validation, so a service never sees
 * unsanitised HTML and no write path can forget to call the sanitiser.
 *
 * Update schemas are the create schema made partial, which is what keeps an
 * admin GET body a valid PUT body: the same fields, none newly required.
 */

/** A rich-text field: sanitised on the way in. */
const richText = richTextOf();

const nullableRichText = richText.nullable();

const text = (max: number): z.ZodString => z.string().trim().min(1).max(max);
const optionalText = (max: number): ZodTypeAny => z.string().trim().max(max).nullable();

/**
 * Marks a write as part of a one-off content import (ADR-059). Admins only:
 * the service refuses it from anyone else. An insight may also carry the date
 * it was first published, which no other write can set.
 */
const legacyImport = z
  .object({
    source: z.enum(LEGACY_SOURCES.values),
    legacyId: z.number().int().min(1),
  })
  .strict();

const insightLegacyImport = legacyImport
  .extend({ publishedAt: z.string().datetime({ offset: true }).optional() })
  .strict();

// Only the title is needed to create one: the rest comes from the template
// (ADR-086, `practice-area-template.helper.ts`).
const practiceAreaCreate = z
  .object({
    slug: slug.optional(),
    title: text(200),
    shortLabel: text(60).optional(),
    // Three texts, because the designs show three (ADR-047).
    summary: text(1000).optional(),
    homeSummary: text(1000).optional(),
    heroIntro: text(1000).optional(),
    image: objectIdRef.optional(),
    heroImages: mediaIdList.optional(),
    overview: optionalText(3000).optional(),
    coreServices: z
      .array(
        z
          .object({
            title: text(160),
            description: text(600),
            icon: optionalText(60).optional(),
          })
          .strict()
      )
      .min(1)
      .max(6)
      .optional(),
    approach: z
      .object({ text: text(1500), points: z.array(text(300)).max(10) })
      .strict()
      .nullable()
      .optional(),
    industries: z.array(objectId).max(20).optional(),
    lead: objectIdRef.optional(),
    keyContacts: z.array(objectId).max(6).optional(),
    pinnedPublications: z.array(objectId).max(6).optional(),
    featuredOnHome: z.boolean().optional(),
    homeOrder: z.number().int().min(0).max(100).nullable().optional(),
    showInFooter: z.boolean().optional(),
    seo: seoBasic.optional(),
  })
  .strict();

const personCreate = z
  .object({
    slug: slug.optional(),
    honorific: optionalText(20).optional(),
    firstName: text(80),
    lastName: text(80),
    postNominals: optionalText(40).optional(),
    role: z.enum(PERSON_ROLES.values),
    jobTitle: optionalText(80).optional(),
    photo: objectIdRef.optional(),
    linkedinUrl: safeUrl.nullable().optional(),
    instagramUrl: safeUrl.nullable().optional(),
    // Public since v2 (ADR-052).
    email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
    cardBio: optionalText(400).optional(),
    bio: nullableRichText.optional(),
    quote: optionalText(600).optional(),
    primaryPracticeArea: objectIdRef.optional(),
    practiceAreas: z.array(objectId).max(30).optional(),
    education: z
      .object({
        intro: optionalText(2000),
        entries: z
          .array(
            z
              .object({
                qualification: text(300),
                year: z.number().int().min(1900).max(2200).nullable(),
              })
              .strict()
          )
          .max(20),
      })
      .strict()
      .optional(),
    memberships: z.array(text(200)).max(30).optional(),
    publications: z
      .array(
        z
          .object({
            title: text(300),
            date: optionalText(40),
            label: optionalText(120),
            insight: objectIdRef,
            // Publisher or link, year and an optional PDF (ADR-087).
            publisher: optionalText(200).optional(),
            url: safeUrl.nullable().optional(),
            year: z.number().int().min(1900).max(2200).nullable().optional(),
            document: objectIdRef.optional(),
          })
          .strict()
      )
      .max(50)
      .optional(),
    recognition: z
      .array(
        z
          .object({
            quote: text(1000),
            source: text(200),
            year: z.number().int().min(1900).max(2200).nullable(),
          })
          .strict()
      )
      .max(20)
      .optional(),
    office: objectIdRef.optional(),
    featuredInLeadership: z.boolean().optional(),
    legacyImport: legacyImport.optional(),
  })
  .strict();

/** Exactly one of `person` and `name`; a photo only goes with a name (ADR-064). */
const coAuthor = z
  .object({
    person: objectIdRef.optional(),
    name: optionalText(120).optional(),
    photo: objectIdRef.optional(),
  })
  .strict()
  .refine((value) => Boolean(value.person) !== Boolean(value.name), {
    path: ['name'],
    message: 'a co-author names exactly one of person and name',
  })
  .refine((value) => !(value.photo && value.person), {
    path: ['photo'],
    message: 'a photo goes with a name; an attorney uses their profile photo',
  });

const isoDateTime = z.string().datetime({ offset: true });

/** An event post's details (ADR-091). */
const insightEvent = z
  .object({
    startsAt: isoDateTime.nullable(),
    endsAt: isoDateTime.nullable(),
    venue: optionalText(300),
    registrationUrl: safeUrl.nullable(),
    closeRegistration: z.boolean(),
  })
  .strict();

const insightBase = z
  .object({
    slug: slug.optional(),
    title: text(300),
    excerpt: optionalText(1000).optional(),
    body: nullableRichText.optional(),
    // `type` decides the fields and sets `format`; `format` alone is still
    // accepted from a client that predates types (ADR-091).
    format: z.enum(INSIGHT_FORMATS.values).optional(),
    type: z.enum(INSIGHT_TYPES.values).optional(),
    event: insightEvent.nullable().optional(),
    linkedPerson: objectIdRef.optional(),
    linkedPost: objectIdRef.optional(),
    newsletter: z
      .object({ issue: optionalText(60), contents: z.array(text(300)).max(40) })
      .strict()
      .nullable()
      .optional(),
    publication: z
      .object({ publisher: optionalText(120), shareDocument: z.boolean() })
      .strict()
      .nullable()
      .optional(),
    seo: seo.strict().optional(),
    videoUrl: safeUrl.nullable().optional(),
    externalUrl: safeUrl.nullable().optional(),
    document: objectIdRef.optional(),
    // One category: an insight sits in one tab (ADR-069).
    // Must name a category that exists; the service checks (ADR-092).
    categories: z.array(categoryKey).length(1),
    practiceAreas: z.array(objectId).max(30).optional(),
    // Must name topics that exist; the service checks (ADR-155).
    topics: z.array(objectId).max(20).optional(),
    author: objectIdRef.optional(),
    authorName: optionalText(120).optional(),
    authorPhoto: objectIdRef.optional(),
    coAuthors: z.array(coAuthor).max(8).optional(),
    coverImage: objectIdRef.optional(),
    // Photos and videos, in order (ADR-072).
    gallery: z.array(objectId).max(40).optional(),
    featured: z.boolean().optional(),
    showOnHome: z.boolean().optional(),
    // The date the insight shows (ADR-073). Only an admin may change it, and
    // the service audits the change; any role may send back what a GET gave.
    publishedAt: z.string().datetime({ offset: true }).nullable().optional(),
    legacyImport: insightLegacyImport.optional(),
  })
  .strict();

/**
 * The model enforces this too, but catching it here gives the editor a field
 * path rather than a Mongoose validation message. Written inline on each
 * schema because Zod infers the argument type from the schema it is attached
 * to, and a shared callback would have to be typed against both.
 */
const VIDEO_URL_ISSUE: z.CustomErrorParams = {
  path: ['videoUrl'],
  message: 'videoUrl is required when format is "video"',
};

/** "Read Article" goes to one place: an external URL or an uploaded PDF (ADR-051). */
const ONE_TARGET_ISSUE: z.CustomErrorParams = {
  path: ['document'],
  message: 'set either externalUrl or document, not both',
};

/** An insight credits an attorney's profile or names a writer, not both (ADR-060). */
const ONE_AUTHOR_ISSUE: z.CustomErrorParams = {
  path: ['authorName'],
  message: 'set either author or authorName, not both',
};

/** An attorney shows their profile photo; `authorPhoto` is the named writer's (ADR-064). */
const AUTHOR_PHOTO_ISSUE: z.CustomErrorParams = {
  path: ['authorPhoto'],
  message: "authorPhoto is the named writer's photo; an attorney uses their profile photo",
};

/** `format` must agree with `type` when a body sends both (ADR-091). */
const TYPE_FORMAT_ISSUE: z.CustomErrorParams = {
  path: ['format'],
  message: 'format must be "video" for a video post and "article" for every other type',
};

interface TypedInsight {
  type?: InsightType;
  format?: InsightFormat;
  videoUrl?: string | null;
  externalUrl?: string | null;
  document?: string | null;
}

const isVideo = (value: TypedInsight): boolean =>
  value.type === undefined ? value.format === 'video' : value.type === 'video';

const typeAgrees = (value: TypedInsight): boolean =>
  value.type === undefined ||
  value.format === undefined ||
  formatForType(value.type) === value.format;

/** An external publication has both a link and a PDF; every other post one at most. */
const oneTarget = (value: TypedInsight): boolean =>
  !(value.externalUrl && value.document) || value.type === 'external_publication';

/**
 * Fill in whichever of `type` and `format` is missing, so the stored pair always
 * agrees: `format` follows `type`, and `format` alone gives an article or a video.
 */
const withTypeAndFormat = <T extends TypedInsight>(value: T): T => {
  if (value.type !== undefined) return { ...value, format: formatForType(value.type) };
  if (value.format !== undefined) return { ...value, type: value.format };
  return value;
};

const insightCreate = insightBase
  .refine(typeAgrees, TYPE_FORMAT_ISSUE)
  .refine((value) => !isVideo(value) || Boolean(value.videoUrl), VIDEO_URL_ISSUE)
  .refine(oneTarget, ONE_TARGET_ISSUE)
  .refine((value) => !(value.author && value.authorName), ONE_AUTHOR_ISSUE)
  .refine((value) => !(value.author && value.authorPhoto), AUTHOR_PHOTO_ISSUE)
  .transform(withTypeAndFormat);

const officeCreate = z
  .object({
    slug: slug.optional(),
    name: text(80),
    address: text(400),
    hours: text(200),
    location: z
      .object({
        type: z.literal('Point'),
        // GeoJSON order, which is the reverse of how people say it.
        coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
      })
      .strict()
      .nullable()
      .optional(),
    directionsUrl: safeUrl.nullable().optional(),
    phone: optionalText(40).optional(),
    email: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
    photo: objectIdRef.optional(),
  })
  .strict();

const recognitionDirectoryCreate = z
  .object({
    slug: slug.optional(),
    name: text(160),
    logo: objectIdRef.optional(),
    heroSubtitle: optionalText(600).optional(),
    heroImages: mediaIdList.optional(),
  })
  .strict();

const awardCreate = z
  .object({
    slug: slug.optional(),
    directory: objectId,
    title: text(200),
    year: z.number().int().min(1900).max(2200),
    badge: objectIdRef.optional(),
    featuredOnHome: z.boolean().optional(),
    awardedTo: objectIdRef.optional(),
  })
  .strict();

const industryCreate = z
  .object({
    slug: slug.optional(),
    name: text(120),
  })
  .strict();

const faqCreate = z
  .object({
    slug: slug.optional(),
    question: text(300),
    answer: richText,
    // The pages that show it; null shows it everywhere (ADR-102).
    showOn: z.array(z.enum(FAQ_PLACES)).max(FAQ_PLACES.length).nullable().optional(),
  })
  .strict();

const jobCreate = z
  .object({
    slug: slug.optional(),
    title: text(200),
    practiceArea: objectIdRef.optional(),
    description: richText,
    requirements: nullableRichText.optional(),
    experience: optionalText(200).optional(),
    employmentType: z.enum(EMPLOYMENT_TYPES.values),
    // The design's form has no work mode, so it defaults to onsite (ADR-088).
    workMode: z.enum(WORK_MODES.values).optional(),
    office: objectIdRef.optional(),
    closingDate: z.string().datetime().nullable().optional(),
    autoClose: z.boolean().optional(),
    isOpen: z.boolean().optional(),
    applyBy: z.enum(JOB_APPLY_BY).optional(),
    applyEmail: z.string().trim().toLowerCase().email().max(254).nullable().optional(),
    applySubject: optionalText(200).optional(),
    applyUrl: safeUrl.nullable().optional(),
  })
  .strict();

/**
 * A custom page (ADR-103). What a create leaves out comes from its template.
 * A dropdown placement names the top-level menu item it sits under.
 */
const customPageCreate = z
  .object({
    slug: slug.optional(),
    name: text(200),
    template: z.enum(CUSTOM_PAGE_TEMPLATES).optional(),
    menuPlacement: z.enum(MENU_PLACEMENTS).optional(),
    menuParent: z
      .string()
      .trim()
      .regex(/^\/[\w\-/]*$/, 'a menu item is named by its path, such as /insights')
      .max(2048)
      .nullable()
      .optional(),
    sections: librarySections.optional(),
    seo: seo.strict().optional(),
  })
  .strict();

/** A calendar day, `YYYY-MM-DD`. */
const day = z.string().date();

const storyVideo = z
  .object({
    video: objectIdRef.optional(),
    url: safeUrl.nullable().optional(),
    poster: objectIdRef.optional(),
    caption: optionalText(300).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.video) !== Boolean(value.url), {
    message: 'a video is either an uploaded file or a link, not both or neither',
  });

/** A Responsible Business story and its ten sections (ADR-121). */
const storyCreate = z
  .object({
    slug: slug.optional(),
    title: text(200),
    startDate: day.nullable().optional(),
    endDate: day.nullable().optional(),
    location: optionalText(120).optional(),
    causes: z.array(objectId).max(10).optional(),
    coverImage: objectIdRef.optional(),
    summary: optionalText(300).optional(),
    body: nullableRichText.optional(),
    gallery: z
      .array(z.object({ image: objectId, caption: optionalText(300).optional() }).strict())
      .max(60)
      .optional(),
    videos: z.array(storyVideo).max(20).optional(),
    links: z
      .array(z.object({ label: text(120), url: safeUrl }).strict())
      .max(20)
      .optional(),
    partners: z.array(objectId).max(20).optional(),
    impact: z
      .array(z.object({ label: text(80), value: z.number().int().min(0) }).strict())
      .max(12)
      .optional(),
    people: z.array(objectId).max(40).optional(),
    downloads: z
      .array(z.object({ document: objectId }).strict())
      .max(10)
      .optional(),
    seo: seo.strict().optional(),
  })
  .strict();

const DROPDOWN_PARENT_ISSUE = {
  message: 'a page in a dropdown names the menu item it sits under',
  path: ['menuParent'],
};
const hasParent = (value: { menuPlacement?: string; menuParent?: string | null }): boolean =>
  value.menuPlacement !== 'dropdown' || Boolean(value.menuParent);

const endsAfterStart = (value: { startDate?: string | null; endDate?: string | null }): boolean =>
  !value.startDate || !value.endDate || value.endDate >= value.startDate;

const END_DATE_ISSUE = { path: ['endDate'], message: 'endDate must not be before startDate' };

const causeCreate = z
  .object({
    slug: slug.optional(),
    name: text(80),
    icon: optionalText(40).optional(),
    description: optionalText(300).optional(),
  })
  .strict();

const partnerCreate = z
  .object({
    slug: slug.optional(),
    name: text(160),
    logo: objectIdRef.optional(),
    website: safeUrl.nullable().optional(),
    description: optionalText(300).optional(),
  })
  .strict();

const proBonoBase = z
  .object({
    slug: slug.optional(),
    title: text(200),
    practiceArea: objectIdRef.optional(),
    summary: text(600),
    beneficiary: optionalText(200).optional(),
    year: z.number().int().min(1967).max(2200),
  })
  .strict();

/** Pro bono highlights never name the client (ADR-122): each text is checked. */
const noClientNames = (value: Record<string, unknown>, ctx: z.RefinementCtx): void => {
  for (const field of ['title', 'summary', 'beneficiary']) {
    const name = findClientName(value[field] as string | null | undefined);
    if (name !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `This looks like a name: “${name}”. Pro bono highlights never name clients; describe who was helped instead.`,
      });
    }
  }
};

const proBonoCreate = proBonoBase.superRefine(noClientNames);

/** Partial of the base, with the same cross-field rule reapplied. */
const insightUpdate = insightBase
  .partial()
  .strict()
  .refine(typeAgrees, TYPE_FORMAT_ISSUE)
  .refine((value) => !isVideo(value) || Boolean(value.videoUrl), VIDEO_URL_ISSUE)
  .refine(oneTarget, ONE_TARGET_ISSUE)
  .refine((value) => !(value.author && value.authorName), ONE_AUTHOR_ISSUE)
  .refine((value) => !(value.author && value.authorPhoto), AUTHOR_PHOTO_ISSUE)
  .transform(withTypeAndFormat);

export const CONTENT_CREATE_SCHEMAS: Record<AdminCollection, ZodTypeAny> = {
  'practice-areas': practiceAreaCreate,
  people: personCreate,
  insights: insightCreate,
  offices: officeCreate,
  'recognition-directories': recognitionDirectoryCreate,
  awards: awardCreate,
  industries: industryCreate,
  faqs: faqCreate,
  jobs: jobCreate,
  'custom-pages': customPageCreate.refine(hasParent, DROPDOWN_PARENT_ISSUE),
  stories: storyCreate.refine(endsAfterStart, END_DATE_ISSUE),
  causes: causeCreate,
  partners: partnerCreate,
  'pro-bono': proBonoCreate,
};

/**
 * An update must change something.
 *
 * `{}` would otherwise be a valid PATCH: it passes every partial schema,
 * consumes the `If-Match` revision, bumps it and invalidates the caches, all
 * for a write that changed nothing. The spec says `minProperties: 1` on every
 * `<Name>Update`, so this is what enforces it.
 */
const nonEmpty = (schema: ZodTypeAny): ZodTypeAny =>
  schema.refine((value) => Object.keys(value as object).length > 0, {
    message: 'at least one field is required',
  });

export const CONTENT_UPDATE_SCHEMAS: Record<AdminCollection, ZodTypeAny> = {
  'practice-areas': nonEmpty(practiceAreaCreate.partial().strict()),
  people: nonEmpty(personCreate.partial().strict()),
  insights: nonEmpty(insightUpdate),
  offices: nonEmpty(officeCreate.partial().strict()),
  'recognition-directories': nonEmpty(recognitionDirectoryCreate.partial().strict()),
  awards: nonEmpty(awardCreate.partial().strict()),
  industries: nonEmpty(industryCreate.partial().strict()),
  faqs: nonEmpty(faqCreate.partial().strict()),
  jobs: nonEmpty(jobCreate.partial().strict()),
  'custom-pages': nonEmpty(
    customPageCreate.partial().strict().refine(hasParent, DROPDOWN_PARENT_ISSUE)
  ),
  stories: nonEmpty(storyCreate.partial().strict().refine(endsAfterStart, END_DATE_ISSUE)),
  causes: nonEmpty(causeCreate.partial().strict()),
  partners: nonEmpty(partnerCreate.partial().strict()),
  'pro-bono': nonEmpty(proBonoBase.partial().strict().superRefine(noClientNames)),
};

/**
 * The fields a version restore writes back (ADR-076): every write field but the
 * slug (restoring content must not move its URL), the date (ADR-073 makes that
 * an administrator's audited change) and an import marker.
 */
const restorable = (shape: Record<string, unknown>): readonly string[] =>
  Object.keys(shape).filter((field) => !['slug', 'publishedAt', 'legacyImport'].includes(field));

export const CONTENT_RESTORE_FIELDS: Record<AdminCollection, readonly string[]> = {
  'practice-areas': restorable(practiceAreaCreate.shape),
  people: restorable(personCreate.shape),
  insights: restorable(insightBase.shape),
  offices: restorable(officeCreate.shape),
  'recognition-directories': restorable(recognitionDirectoryCreate.shape),
  awards: restorable(awardCreate.shape),
  industries: restorable(industryCreate.shape),
  faqs: restorable(faqCreate.shape),
  jobs: restorable(jobCreate.shape),
  'custom-pages': restorable(customPageCreate.shape),
  stories: restorable(storyCreate.shape),
  causes: restorable(causeCreate.shape),
  partners: restorable(partnerCreate.shape),
  'pro-bono': restorable(proBonoBase.shape),
};

export const adminCollectionParams = z.object({ collection: z.enum(ADMIN_COLLECTIONS) });

export const adminItemParams = adminCollectionParams.extend({ id: objectId });

export const listContentQuery = pagination.extend({
  status: z.enum(['draft', 'published']).optional(),
  q: z.string().trim().max(200).optional(),
  // Insights only (ADR-092, ADR-093); other collections ignore them.
  category: categoryKey.optional(),
  review: z.enum(['in_review', 'changes_requested', 'approved']).optional(),
  // Stories only (ADR-121); other collections ignore them.
  cause: objectId.optional(),
  partner: objectId.optional(),
  year: z.coerce.number().int().min(1967).max(2200).optional(),
  // I1's "Scheduled" filter and the posts tagged with an area (ADR-133).
  scheduled: z.literal('true').optional(),
  practiceArea: objectId.optional(),
  // A topic's posts, or those with no practice area and no topic (ADR-155).
  topic: objectId.optional(),
  untagged: z.literal('true').optional(),
});

export const reorderBody = z.object({ ids: z.array(objectId).min(1).max(500) });

export type ListContentQuery = z.infer<typeof listContentQuery>;
export type AdminItemParams = z.infer<typeof adminItemParams>;
