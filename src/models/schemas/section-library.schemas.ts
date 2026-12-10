import { Schema } from 'mongoose';
import { FORM_SECTION_KINDS, LIBRARY_SECTION_TYPES } from '../../constants/enums.js';
import type { ILibrarySection } from '../../interfaces/section-library.interface.js';
import { linkSchema } from './common.schemas.js';

/**
 * A section from the library (ADR-103), stored flat: one schema with every
 * type's fields, each optional, so references can be populated by path. Which
 * fields a type has is the Zod union's job, checked on every write.
 */

const subSchema = { _id: false, versionKey: false } as const;
const text = (max: number): Record<string, unknown> => ({
  type: String,
  default: undefined,
  trim: true,
  maxlength: max,
});
const media = { type: Schema.Types.ObjectId, ref: 'Media', default: undefined };

const agendaItemSchema = new Schema(
  { time: text(40), title: text(200), text: text(600) },
  subSchema
);

const speakerSchema = new Schema(
  {
    person: { type: Schema.Types.ObjectId, ref: 'Person', default: null },
    name: text(120),
    role: text(160),
    photo: { ...media, default: null },
  },
  subSchema
);

const logoSchema = new Schema(
  { image: { ...media, default: null }, name: text(120), url: text(2048) },
  subSchema
);

export const librarySectionSchema = new Schema<ILibrarySection>(
  {
    type: { type: String, required: true, enum: LIBRARY_SECTION_TYPES },
    hidden: { type: Boolean, default: false },
    after: text(60),
    title: text(200),
    heading: text(200),
    text: text(600),
    body: { type: String, default: undefined, maxlength: 20_000 },
    image: media,
    imageSide: { type: String, enum: ['left', 'right'], default: undefined },
    primaryButton: { type: linkSchema, default: undefined },
    secondaryButton: { type: linkSchema, default: undefined },
    button: { type: linkSchema, default: undefined },
    startsAt: { type: Date, default: undefined },
    endsAt: { type: Date, default: undefined },
    venue: text(300),
    dressCode: text(120),
    items: { type: [agendaItemSchema], default: undefined },
    speakers: { type: [speakerSchema], default: undefined },
    images: { type: [{ type: Schema.Types.ObjectId, ref: 'Media' }], default: undefined },
    videoUrl: text(2048),
    video: media,
    poster: media,
    faqs: { type: [{ type: Schema.Types.ObjectId, ref: 'Faq' }], default: undefined },
    logos: { type: [logoSchema], default: undefined },
    kind: { type: String, enum: FORM_SECTION_KINDS, default: undefined },
  },
  subSchema
);
