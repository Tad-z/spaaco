import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { ISettings } from '../interfaces/settings.interface.js';
import { linkSchema } from './schemas/common.schemas.js';
import { settingsNotificationsSchema } from './schemas/notification.schemas.js';
import {
  ANNOUNCEMENT_COLOURS,
  LINK_KINDS,
  MANDATE_FIELDS,
  NAV_DROPDOWNS,
} from '../constants/enums.js';

const subSchema = { _id: false, versionKey: false } as const;
const line = (max: number, required = true): Record<string, unknown> =>
  required
    ? { type: String, required: true, trim: true, maxlength: max }
    : { type: String, default: null, trim: true, maxlength: max };

// The contact email directory, named by key wherever it is used (ADR-101).
const contactEntrySchema = new Schema(
  {
    key: line(40),
    label: line(80),
    email: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
    phone: line(40, false),
  },
  subSchema
);

// The system pages' text; their layout is fixed (ADR-101).
const notFoundPageSchema = new Schema(
  { heading: line(200), text: line(600), links: { type: [linkSchema], default: [] } },
  subSchema
);

const unsubscribePageSchema = new Schema(
  {
    heading: line(200),
    text: line(600),
    fieldLabel: line(80),
    buttonLabel: line(60),
    successMessage: line(600),
  },
  subSchema
);

const searchPageSchema = new Schema(
  {
    helperText: line(300),
    noResultsMessage: line(600),
    links: { type: [linkSchema], default: [] },
  },
  subSchema
);

const mandatePageSchema = new Schema(
  {
    stepNames: { type: [String], default: [] },
    fieldLabels: {
      type: new Schema(
        Object.fromEntries(MANDATE_FIELDS.map((field) => [field, line(80, false)])),
        subSchema
      ),
      default: () => ({}),
    },
    consentText: line(1000),
    confirmationTitle: line(200),
    confirmationText: line(1000),
  },
  subSchema
);

// The header menu as the editor orders it (ADR-102).
const menuItemSchema = new Schema(
  {
    label: line(120),
    href: line(2048),
    kind: { type: String, required: true, enum: LINK_KINDS.values },
    dropdown: { type: String, enum: [...NAV_DROPDOWNS, null], default: null },
    children: { type: [linkSchema], default: [] },
  },
  subSchema
);

const menuSchema = new Schema(
  { items: { type: [menuItemSchema], default: [] }, button: { type: linkSchema, default: null } },
  subSchema
);

const announcementSchema = new Schema(
  {
    show: { type: Boolean, default: false },
    text: line(300),
    link: { type: linkSchema, default: null },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    colour: { type: String, enum: ANNOUNCEMENT_COLOURS, default: 'black' },
    dismissible: { type: Boolean, default: true },
  },
  subSchema
);

/** Exactly one document, keyed `site`. */
const settingsSchema = new Schema<ISettings>(
  {
    key: { type: String, required: true, unique: true, enum: ['site'], default: 'site' },
    firmName: { type: String, required: true, trim: true, maxlength: 160 },
    legalDescriptor: { type: String, required: true, trim: true, maxlength: 200 },
    tagline: { type: String, required: true, trim: true, maxlength: 300 },
    foundedYear: { type: Number, required: true, min: 1800, max: 2200 },
    phone: { type: String, default: null, trim: true, maxlength: 40 },
    email: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
    socials: {
      instagram: { type: String, default: null, trim: true, maxlength: 2048 },
      facebook: { type: String, default: null, trim: true, maxlength: 2048 },
      x: { type: String, default: null, trim: true, maxlength: 2048 },
      linkedin: { type: String, default: null, trim: true, maxlength: 2048 },
      youtube: { type: String, default: null, trim: true, maxlength: 2048 },
    },
    copyright: { type: String, required: true, trim: true, maxlength: 300 },
    faqSection: {
      eyebrow: { type: String, default: null, trim: true, maxlength: 160 },
      title: { type: String, required: true, trim: true, maxlength: 200 },
    },
    stillHaveQuestions: {
      title: { type: String, required: true, trim: true, maxlength: 200 },
      text: { type: String, required: true, trim: true, maxlength: 600 },
      actions: { type: [linkSchema], default: [] },
    },
    contactCallout: {
      title: { type: String, required: true, trim: true, maxlength: 200 },
      text: { type: String, required: true, trim: true, maxlength: 800 },
      primaryCta: { type: linkSchema, default: null },
      secondaryCta: { type: linkSchema, default: null },
    },
    // The editable parts of the nav and footer (ADR-050).
    aboutAnchors: { type: [linkSchema], default: [] },
    footerLinks: { type: [linkSchema], default: [] },
    legalLinks: { type: [linkSchema], default: [] },
    newsletter: {
      title: { type: String, required: true, trim: true, maxlength: 200 },
      note: { type: String, required: true, trim: true, maxlength: 300 },
      successMessage: { type: String, default: null, trim: true, maxlength: 300 },
    },
    menu: { type: menuSchema, default: null },
    announcement: { type: announcementSchema, default: null },
    contactDirectory: { type: [contactEntrySchema], default: undefined },
    notFoundPage: { type: notFoundPageSchema, default: null },
    unsubscribePage: { type: unsubscribePageSchema, default: null },
    searchPage: { type: searchPageSchema, default: null },
    mandatePage: { type: mandatePageSchema, default: null },
    // T1 General and Search defaults (ADR-143).
    logo: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    favicon: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    shareImage: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    seoDefaults: {
      type: new Schema(
        {
          title: { type: String, required: true, trim: true, maxlength: 120 },
          description: { type: String, required: true, trim: true, maxlength: 300 },
        },
        { _id: false, strict: 'throw' }
      ),
      default: null,
    },
    // Who hears about enquiries, messages, reviews and AI questions (ADR-081).
    notifications: { type: settingsNotificationsSchema, default: () => ({}) },
    revision: { type: Number, default: 0 },
  },
  { timestamps: true, strict: 'throw' }
);

// Every save bumps the revision, so a stale If-Match is detectable (ADR-015).
settingsSchema.pre('save', function (next) {
  if (!this.isNew) this.revision += 1;
  next();
});

settingsSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    const { _id, __v, ...rest } = ret;
    return { ...rest, id: _id.toHexString() };
  },
});

export const Settings: Model<ISettings> = model<ISettings>('Settings', settingsSchema);
