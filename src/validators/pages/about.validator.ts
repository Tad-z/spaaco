import { z } from 'zod';
import {
  hero,
  iconItem,
  objectIdRef,
  paragraphs,
  seo,
  stat,
  titledBody,
} from '../common.validator.js';

const sectionWithImage = {
  eyebrow: z.string().trim().max(160).nullable(),
  title: z.string().trim().min(1).max(200),
  image: objectIdRef,
};

// How a section appears in the About Us menu (ADR-085). Optional, so a page
// saved before it still validates; unset means the section's default.
const menu = {
  menuName: z.string().trim().min(1).max(60).nullable().optional(),
  showInMenu: z.boolean().nullable().optional(),
};

export const aboutPageSchema = z
  .object({
    hero,
    story: z
      .object({
        eyebrow: z.string().trim().max(160).nullable(),
        title: z.string().trim().min(1).max(200),
        paragraphs,
        quote: z.string().trim().max(600).nullable(),
        quotePerson: objectIdRef,
        // "…download a copy of our profile here". The document is a PDF from
        // the media library; its kind is checked on write (ADR-053).
        profileDownload: z
          .object({
            leadText: z.string().trim().min(1).max(300),
            linkLabel: z.string().trim().min(1).max(60),
            document: objectIdRef,
          })
          .strict()
          .nullable(),
        ...menu,
      })
      .strict(),
    stats: z
      .object({
        title: z.string().trim().min(1).max(200),
        items: z.array(stat).max(8),
        ...menu,
      })
      .strict(),
    missionSection: z
      .object({ ...sectionWithImage, items: z.array(titledBody).max(8), ...menu })
      .strict(),
    principles: z
      .object({ ...sectionWithImage, items: z.array(iconItem).max(12), ...menu })
      .strict(),
    // The rows are the recognition directories, composed at read time.
    awardsList: z
      .object({
        ...sectionWithImage,
        paragraph: z.string().trim().max(1000).nullable().optional(),
        ...menu,
      })
      .strict(),
    seo,
  })
  .strict();

export type AboutPageInput = z.infer<typeof aboutPageSchema>;
