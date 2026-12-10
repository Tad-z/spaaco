import type { Types } from 'mongoose';
import type { IContentFields, ILegacyImport } from './common.interface.js';
import type { PersonRole } from '../types/api.js';

/** One line in a profile's Education list. */
export interface IEducationEntry {
  qualification: string;
  year?: number | null;
}

export interface IEducation {
  intro?: string | null;
  entries: IEducationEntry[];
}

/** A publication the firm lists on a profile (ADR-070). */
export interface IPersonPublication {
  title: string;
  /** Display text, such as "September 2025". */
  date?: string | null;
  /** The practice area or category shown beside the date. */
  label?: string | null;
  /** Null when the title has no page on this site. */
  insight?: Types.ObjectId | null;
  /** Where it appeared, when not on this site (ADR-087). */
  publisher?: string | null;
  url?: string | null;
  year?: number | null;
  /** An optional PDF: with one, the title becomes a download link. */
  document?: Types.ObjectId | null;
}

/** A ranking quote on a profile, word for word (ADR-087). */
export interface IPersonRecognition {
  quote: string;
  source: string;
  year?: number | null;
}

/**
 * An attorney.
 *
 * `displayName` and `roleLabel` are deliberately not stored: serializers derive
 * them, so a label change never needs a data migration.
 */
export interface IPerson extends IContentFields {
  honorific?: string | null;
  firstName: string;
  lastName: string;
  postNominals?: string | null;
  role: PersonRole;
  /** Shown instead of the role name, e.g. "Chief Operating Officer" (ADR-061). */
  jobTitle?: string | null;
  photo?: Types.ObjectId | null;
  linkedinUrl?: string | null;
  instagramUrl?: string | null;
  /** Public: shown on the profile and the practice-lead card (ADR-052). */
  email?: string | null;
  /** The short italic line on the back of the card. */
  cardBio?: string | null;
  /** Sanitised HTML, two or more paragraphs. */
  bio?: string | null;
  /** Only used for the Managing Partner's pull quote on the About page. */
  quote?: string | null;
  /** Shown under the portrait on the profile. */
  primaryPracticeArea?: Types.ObjectId | null;
  /** The card-back chips. */
  practiceAreas: Types.ObjectId[];
  education: IEducation;
  memberships: string[];
  /** Empty means the profile shows their latest insights instead (ADR-070). */
  publications: IPersonPublication[];
  /** Ranking quotes, shown in this order (ADR-087). */
  recognition: IPersonRecognition[];
  office?: Types.ObjectId | null;
  featuredInLeadership: boolean;
  /** Set when they leave the firm; cleared when the profile is published again (ADR-087). */
  leftAt?: Date | null;
  /** Set when the record came from a content import (ADR-059). */
  legacy?: ILegacyImport | null;
}
