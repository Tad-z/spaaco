import { z } from 'zod';
import { link, nullableLink, objectId, safeUrl } from './common.validator.js';
import {
  ANNOUNCEMENT_COLOURS,
  LINK_KINDS,
  MANDATE_FIELDS,
  NAV_DROPDOWNS,
} from '../constants/enums.js';

/**
 * Site settings, in the shape a PUT must supply.
 *
 * `strict()` throughout, like the page schemas: settings drive the shell of
 * every page, so a misspelled key that silently did nothing would be a
 * site-wide change the editor believes they made.
 */

// `z.string().url()` is `new URL()`, which happily accepts `javascript:`.
const url = safeUrl.nullable();

const line = (max: number): z.ZodString => z.string().trim().min(1).max(max);

/** The contact email directory (ADR-101): each entry named by a key pages use. */
const contactDirectory = z
  .array(
    z
      .object({
        key: z
          .string()
          .trim()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'a key is lowercase words joined by hyphens')
          .max(40),
        label: line(80),
        email: z.string().trim().toLowerCase().email().max(254).nullable(),
        phone: z.string().trim().max(40).nullable(),
      })
      .strict()
  )
  .max(20)
  .superRefine((entries, ctx) => {
    const keys = entries.map((entry) => entry.key);
    keys.forEach((key, index) => {
      if (keys.indexOf(key) !== index) {
        ctx.addIssue({ code: 'custom', path: [index, 'key'], message: `"${key}" is used twice` });
      }
    });
  });

// The system pages' text (ADR-101). Null until the firm sets it.
const notFoundPage = z
  .object({ heading: line(200), text: line(600), links: z.array(link).max(8) })
  .strict();

const unsubscribePage = z
  .object({
    heading: line(200),
    text: line(600),
    fieldLabel: line(80),
    buttonLabel: line(60),
    successMessage: line(600),
  })
  .strict();

const searchPage = z
  .object({ helperText: line(300), noResultsMessage: line(600), links: z.array(link).max(8) })
  .strict();

// The header menu (ADR-102). An automatic dropdown lists its items before the item's own.
const menu = z
  .object({
    items: z
      .array(
        z
          .object({
            label: z.string().trim().min(1).max(120),
            href: z.string().trim().min(1).max(2048),
            kind: z.enum(LINK_KINDS.values),
            dropdown: z.enum(NAV_DROPDOWNS).nullable(),
            children: z.array(link).max(12),
          })
          .strict()
          .superRefine((item, ctx) => {
            // The item is a link in its own right: hold it to a link's rules.
            const parsed = link.safeParse({ label: item.label, href: item.href, kind: item.kind });
            for (const issue of parsed.success ? [] : parsed.error.issues) ctx.addIssue(issue);
          })
      )
      .min(1)
      .max(10),
    button: nullableLink,
  })
  .strict();

const announcement = z
  .object({
    show: z.boolean(),
    text: line(300),
    link: nullableLink,
    startsAt: z.string().datetime({ offset: true }).nullable(),
    endsAt: z.string().datetime({ offset: true }).nullable(),
    colour: z.enum(ANNOUNCEMENT_COLOURS),
    dismissible: z.boolean(),
  })
  .strict()
  .refine(
    (value) =>
      !value.startsAt || !value.endsAt || new Date(value.startsAt) < new Date(value.endsAt),
    { message: 'the bar must end after it starts', path: ['endsAt'] }
  );

const mandatePage = z
  .object({
    stepNames: z.array(line(60)).max(6),
    fieldLabels: z
      .object(Object.fromEntries(MANDATE_FIELDS.map((field) => [field, line(80).nullable()])))
      .partial()
      .strict(),
    consentText: line(1000),
    confirmationTitle: line(200),
    confirmationText: line(1000),
  })
  .strict();

const settingsObject = z
  .object({
    firmName: z.string().trim().min(1).max(160),
    legalDescriptor: z.string().trim().min(1).max(200),
    tagline: z.string().trim().min(1).max(300),
    foundedYear: z.number().int().min(1800).max(2200),
    phone: z.string().trim().max(40).nullable(),
    email: z.string().trim().toLowerCase().email().max(254).nullable(),
    socials: z
      .object({
        instagram: url,
        facebook: url,
        x: url,
        linkedin: url,
        youtube: url,
      })
      .strict(),
    copyright: z.string().trim().min(1).max(300),
    faqSection: z
      .object({
        eyebrow: z.string().trim().max(160).nullable(),
        title: z.string().trim().min(1).max(200),
      })
      .strict(),
    stillHaveQuestions: z
      .object({
        title: z.string().trim().min(1).max(200),
        text: z.string().trim().min(1).max(600),
        actions: z.array(link).max(6),
      })
      .strict(),
    contactCallout: z
      .object({
        title: z.string().trim().min(1).max(200),
        text: z.string().trim().min(1).max(800),
        primaryCta: nullableLink,
        secondaryCta: nullableLink,
      })
      .strict(),
    // The editable parts of the nav and footer (ADR-050).
    aboutAnchors: z.array(link).max(12),
    footerLinks: z.array(link).max(12),
    legalLinks: z.array(link).max(6),
    newsletter: z
      .object({
        title: z.string().trim().min(1).max(200),
        note: z.string().trim().min(1).max(300),
        successMessage: z.string().trim().min(1).max(300).nullable().optional(),
      })
      .strict(),
    menu: menu.nullable().optional(),
    announcement: announcement.nullable().optional(),
    // Optional, so a body from before ADR-101 keeps what is stored.
    contactDirectory: contactDirectory.optional(),
    notFoundPage: notFoundPage.nullable().optional(),
    unsubscribePage: unsubscribePage.nullable().optional(),
    searchPage: searchPage.nullable().optional(),
    mandatePage: mandatePage.nullable().optional(),
    // T1 General and Search defaults (ADR-143); optional, so older bodies keep them.
    logo: objectId.nullable().optional(),
    favicon: objectId.nullable().optional(),
    shareImage: objectId.nullable().optional(),
    seoDefaults: z
      .object({ title: line(120), description: line(300) })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

/**
 * Notification routing is saved live on its own route, not with the settings
 * draft (ADR-131). A body or a stored draft from before still carrying
 * `notifications` has it ignored, so publishing an old draft cannot put old
 * routing back.
 */
export const settingsWriteSchema = z.preprocess((value) => {
  if (typeof value !== 'object' || value === null || !('notifications' in value)) return value;
  const { notifications: _ignored, ...rest } = value as Record<string, unknown>;
  return rest;
}, settingsObject);

export type SettingsWriteInput = z.infer<typeof settingsWriteSchema>;
