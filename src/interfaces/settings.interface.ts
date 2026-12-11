import type { Types } from 'mongoose';
import type { ILink } from './common.interface.js';
import type { ISettingsNotifications } from './notification.interface.js';
import type { ANNOUNCEMENT_COLOURS, MANDATE_FIELDS, NAV_DROPDOWNS } from '../constants/enums.js';

export type MandateField = (typeof MANDATE_FIELDS)[number];

/** Social profiles. Null until the firm supplies each URL. */
export interface ISocials {
  instagram?: string | null;
  facebook?: string | null;
  x?: string | null;
  linkedin?: string | null;
  youtube?: string | null;
}

/** The card beside the FAQ accordion, with its three contact actions. */
export interface IStillHaveQuestions {
  title: string;
  text: string;
  actions: ILink[];
}

/** The footer newsletter block's copy (ADR-066). */
export interface INewsletter {
  title: string;
  note: string;
  /** Shown after signing up (ADR-102). */
  successMessage?: string | null;
}

/** A header menu item (ADR-102): its own dropdown links after any automatic ones. */
export interface IMenuItem extends ILink {
  dropdown?: (typeof NAV_DROPDOWNS)[number] | null;
  children: ILink[];
}

export interface IMenu {
  items: IMenuItem[];
  /** The Discuss a Mandate button. */
  button?: ILink | null;
}

/** The announcement bar (ADR-102). */
export interface IAnnouncement {
  show: boolean;
  text: string;
  link?: ILink | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  colour: (typeof ANNOUNCEMENT_COLOURS)[number];
  dismissible: boolean;
}

/** One address in the contact email directory (ADR-101). */
export interface IContactEntry {
  key: string;
  label: string;
  email?: string | null;
  phone?: string | null;
}

/** T1's Search defaults (ADR-143). */
export interface ISeoDefaults {
  title: string;
  description: string;
}

/** The system pages' text (ADR-101). Each is null until the firm sets it. */
export interface INotFoundPage {
  heading: string;
  text: string;
  links: ILink[];
}

export interface IUnsubscribePage {
  heading: string;
  text: string;
  fieldLabel: string;
  buttonLabel: string;
  successMessage: string;
}

export interface ISearchPage {
  helperText: string;
  noResultsMessage: string;
  links: ILink[];
}

export interface IMandatePage {
  stepNames: string[];
  fieldLabels: Partial<Record<MandateField, string | null>>;
  consentText: string;
  confirmationTitle: string;
  confirmationText: string;
}

export interface IContactCallout {
  title: string;
  text: string;
  primaryCta?: ILink | null;
  secondaryCta?: ILink | null;
}

/**
 * Site-wide settings. Exactly one document, `key: 'site'`.
 *
 * Carries `revision` for optimistic locking, like pages: two editors saving the
 * footer at once must not silently overwrite each other (ADR-015).
 */
export interface ISettings {
  key: 'site';
  firmName: string;
  legalDescriptor: string;
  tagline: string;
  foundedYear: number;
  phone?: string | null;
  email?: string | null;
  socials: ISocials;
  copyright: string;
  faqSection: { eyebrow?: string | null; title: string };
  stillHaveQuestions: IStillHaveQuestions;
  contactCallout: IContactCallout;
  /** The About Us nav dropdown: anchors into the About page (ADR-050). */
  aboutAnchors: ILink[];
  /** The footer's Quick Links column. */
  footerLinks: ILink[];
  legalLinks: ILink[];
  newsletter: INewsletter;
  /** Null keeps the built-in menu (ADR-102). */
  menu?: IMenu | null;
  announcement?: IAnnouncement | null;
  contactDirectory?: IContactEntry[];
  notFoundPage?: INotFoundPage | null;
  unsubscribePage?: IUnsubscribePage | null;
  searchPage?: ISearchPage | null;
  mandatePage?: IMandatePage | null;
  /** T1 General and Search defaults (ADR-143): Media ids and the default title. */
  logo?: Types.ObjectId | null;
  favicon?: Types.ObjectId | null;
  shareImage?: Types.ObjectId | null;
  seoDefaults?: ISeoDefaults | null;
  /** Notification routing by office and kind (ADR-081). Absent on older documents. */
  notifications?: ISettingsNotifications;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}
