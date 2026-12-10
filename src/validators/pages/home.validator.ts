import { z } from 'zod';
import { BUTTON_STYLES, PUBLICATION_MODES } from '../../constants/enums.js';
import { categoryKey } from '../insight-category.validator.js';
import {
  hero,
  iconItem,
  link,
  nullableLink,
  objectId,
  objectIdRef,
  paragraphs,
  pendingLink,
  safeUrl,
  sectionHeader,
  seo,
} from '../common.validator.js';

const dateTime = z.string().datetime({ offset: true }).nullable();

/** A slide's button: a link with a style. Leave it null to hide it (ADR-084). */
const heroButton = link.and(z.object({ style: z.enum(BUTTON_STYLES.values) })).nullable();

const heroSlide = z
  .object({
    image: objectIdRef,
    alt: z.string().trim().max(300).nullable(),
    headline: z.string().trim().min(1).max(200),
    paragraph: z.string().trim().max(600).nullable(),
    primaryButton: heroButton,
    secondaryButton: heroButton,
    hidden: z.boolean(),
    showFrom: dateTime,
    hideAfter: dateTime,
  })
  .strict();

const heroCarousel = z
  .object({
    autoplay: z.boolean(),
    intervalSeconds: z.number().int().min(3).max(30),
    pauseOnHover: z.boolean(),
    showArrows: z.boolean(),
    showDots: z.boolean(),
  })
  .strict();

/**
 * `strict()` throughout: an unknown section is a mistake, not data to keep.
 *
 * What ADR-084 added is optional, so a Home page saved before it still
 * validates and keeps its old behaviour until an editor sets the new parts.
 */
export const homePageSchema = z
  .object({
    hero: hero.extend({
      slides: z.array(heroSlide).max(8).optional(),
      carousel: heroCarousel.optional(),
    }),
    aboutFirm: z
      .object({
        eyebrow: z.string().trim().max(160).nullable().optional(),
        title: z.string().trim().min(1).max(200),
        paragraphs,
        cta: nullableLink,
      })
      .strict(),
    eventFeature: z
      .object({
        flyer: objectIdRef,
        label: z.string().trim().max(160).nullable(),
        title: z.string().trim().min(1).max(200),
        caption: z.string().trim().max(600).nullable(),
        cta: nullableLink,
        hideAfter: dateTime,
      })
      .strict()
      .nullable()
      .optional(),
    videoShowcase: z
      .object({
        videoUrl: safeUrl.nullable(),
        poster: objectIdRef,
        caption: z.string().trim().max(300).nullable(),
      })
      .strict(),
    recognitionSection: z
      .object({
        eyebrow: z.string().trim().max(160).nullable(),
        title: z.string().trim().min(1).max(200),
        image: objectIdRef,
        cta: pendingLink,
        // Awards, in order. Null or absent: the awards flagged for Home.
        badges: z.array(objectId).max(12).nullable().optional(),
      })
      .strict(),
    practiceSection: sectionHeader
      .extend({ areas: z.array(objectId).max(6).nullable().optional() })
      .strict(),
    leadershipSection: sectionHeader
      .extend({ people: z.array(objectId).max(4).nullable().optional() })
      .strict(),
    whyChooseUs: z
      .object({
        eyebrow: z.string().trim().max(160).nullable(),
        title: z.string().trim().min(1).max(200),
        text: z.string().trim().min(1).max(1000),
        points: z.array(iconItem).max(8),
        image: objectIdRef,
      })
      .strict(),
    insightsSection: sectionHeader
      .extend({
        mode: z.enum(PUBLICATION_MODES.values).nullable().optional(),
        count: z.number().int().min(1).max(6).nullable().optional(),
        categories: z.array(categoryKey).max(6).optional(),
        pinned: z.array(objectId).max(6).optional(),
      })
      .strict(),
    seo,
  })
  .strict();

export type HomePageInput = z.infer<typeof homePageSchema>;
