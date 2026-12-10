import { z } from 'zod';
import { FORM_SECTION_KINDS } from '../constants/enums.js';
import { nullableLink, objectId, objectIdRef, richText, safeUrl } from './common.validator.js';

/**
 * The section library (ADR-103): the sections a custom page is built from,
 * and that any page can add beside its own. Every section says whether it is
 * hidden and, on a fixed page, which of the page's sections it follows.
 */

const line = (max: number): z.ZodString => z.string().trim().min(1).max(max);
const optionalLine = (max: number): z.ZodNullable<z.ZodString> => line(max).nullable();

const common = {
  hidden: z.boolean(),
  // On a fixed page: the page section it shows after, null for the end.
  // A custom page orders its sections by their place in the list.
  after: z.string().max(60).nullable().optional(),
};

type SectionShape<K extends string, T extends z.ZodRawShape> = {
  type: z.ZodLiteral<K>;
} & typeof common &
  T;

const section = <K extends string, T extends z.ZodRawShape>(
  type: K,
  shape: T
): z.ZodObject<SectionShape<K, T>, 'strict'> =>
  z.object({ type: z.literal(type), ...common, ...shape }).strict();

const hero = section('hero', {
  title: line(200),
  text: optionalLine(600),
  image: objectIdRef,
  primaryButton: nullableLink,
  secondaryButton: nullableLink,
});

const text = section('text', { heading: optionalLine(200), body: richText(20_000) });

const imageText = section('imageText', {
  heading: optionalLine(200),
  body: richText(20_000),
  image: objectIdRef,
  imageSide: z.enum(['left', 'right']),
});

const eventDetails = section('eventDetails', {
  startsAt: z.string().datetime({ offset: true }).nullable(),
  endsAt: z.string().datetime({ offset: true }).nullable(),
  venue: optionalLine(300),
  dressCode: optionalLine(120),
  button: nullableLink,
});

const agenda = section('agenda', {
  heading: optionalLine(200),
  items: z
    .array(z.object({ time: line(40), title: line(200), text: optionalLine(600) }).strict())
    .max(30),
});

// A speaker is someone from Our People, or a guest named here.
const speaker = z
  .object({
    person: objectIdRef,
    name: optionalLine(120),
    role: optionalLine(160),
    photo: objectIdRef,
  })
  .strict()
  .refine((value) => value.person !== null || value.name !== null, {
    message: 'a speaker is a person from Our People or a named guest',
    path: ['name'],
  });

const speakers = section('speakers', {
  heading: optionalLine(200),
  speakers: z.array(speaker).max(20),
});

const gallery = section('gallery', {
  heading: optionalLine(200),
  text: optionalLine(600),
  images: z.array(objectId).max(60),
});

const video = section('video', {
  title: optionalLine(200),
  text: optionalLine(600),
  videoUrl: safeUrl.nullable(),
  video: objectIdRef,
  poster: objectIdRef,
});

const faqs = section('faqs', { heading: optionalLine(200), faqs: z.array(objectId).max(20) });

const cta = section('cta', { title: line(200), text: optionalLine(600), button: nullableLink });

const logos = section('logos', {
  heading: optionalLine(200),
  logos: z
    .array(z.object({ image: objectId, name: optionalLine(120), url: safeUrl.nullable() }).strict())
    .max(40),
});

const form = section('form', {
  kind: z.enum(FORM_SECTION_KINDS),
  heading: optionalLine(200),
  text: optionalLine(600),
});

export const librarySection = z
  .discriminatedUnion('type', [
    hero,
    text,
    imageText,
    eventDetails,
    agenda,
    speakers,
    gallery,
    video,
    faqs,
    cta,
    logos,
    form,
  ])
  .superRefine((value, ctx) => {
    if (value.type === 'video' && (value.videoUrl === null) === (value.video === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['videoUrl'],
        message: 'a video is an uploaded file or a link, one of the two',
      });
    }
  });

export const librarySections = z.array(librarySection).max(30);

export type LibrarySectionInput = z.infer<typeof librarySection>;
