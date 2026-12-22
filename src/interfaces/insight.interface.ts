import type { Types } from 'mongoose';
import type { IContentFields, ILegacyImport } from './common.interface.js';
import type { InsightCategory, InsightFormat, InsightType } from '../types/api.js';

/** An attorney on the site (`person`), or anyone else by `name` with an optional `photo`. */
export interface IInsightCoAuthor {
  person?: Types.ObjectId | null;
  name?: string | null;
  photo?: Types.ObjectId | null;
}

/** An event post's details (ADR-091). */
export interface IInsightEvent {
  startsAt?: Date | null;
  endsAt?: Date | null;
  venue?: string | null;
  registrationUrl?: string | null;
  /** Hide the registration link once the event is past. */
  closeRegistration: boolean;
}

/** A newsletter issue's label and contents list (ADR-091). */
export interface IInsightNewsletter {
  issue?: string | null;
  contents: string[];
}

/** Where an external publication appeared (ADR-091). */
export interface IInsightPublication {
  publisher?: string | null;
  /** The publisher's terms let the firm share the PDF. */
  shareDocument: boolean;
}

/** Search and share settings (ADR-091, Z4). */
export interface IInsightSeo {
  title?: string | null;
  description?: string | null;
  ogImage?: Types.ObjectId | null;
}

/** An account in the review, by name at the time (ADR-093). */
export interface IReviewActor {
  user: Types.ObjectId;
  name: string;
}

/** A reviewer's comment on a quoted passage. */
export interface IReviewComment {
  _id: Types.ObjectId;
  author: IReviewActor;
  quote: string;
  body: string;
  createdAt: Date;
  resolvedAt?: Date | null;
  resolvedBy?: IReviewActor | null;
}

/** Where a post stands in review (ADR-093). */
export interface IInsightReview {
  state: 'in_review' | 'changes_requested' | 'approved';
  reviewer: IReviewActor;
  submittedBy: IReviewActor;
  submittedAt: Date;
  note?: string | null;
  /** The reviewer's message when sending it back. */
  message?: string | null;
  sentBackAt?: Date | null;
  /** When the chosen reviewer first opened it (ADR-133). */
  openedAt?: Date | null;
  /** The title and body the reviewer saw when sending it back. */
  previous?: { title: string; body?: string | null } | null;
  approvedBy?: IReviewActor | null;
  approvedAt?: Date | null;
  comments: IReviewComment[];
}

/** An article, news item, video or pro bono story. */
export interface IInsight extends IContentFields {
  title: string;
  excerpt?: string | null;
  /** Sanitised HTML. Null for video insights. */
  body?: string | null;
  format: InsightFormat;
  /** The post type, which decides its fields; `format` follows it (ADR-091). */
  type: InsightType;
  event?: IInsightEvent | null;
  /** An announcement's profile card. */
  linkedPerson?: Types.ObjectId | null;
  /** A post linked at the top of this one: a gallery's event, or the post a follow-up updates. */
  linkedPost?: Types.ObjectId | null;
  newsletter?: IInsightNewsletter | null;
  publication?: IInsightPublication | null;
  seo?: IInsightSeo | null;
  /** The review workflow's state; never part of an edit (ADR-093). */
  review?: IInsightReview | null;
  /** Required when `format` is `video`. A YouTube, Vimeo or Cloudinary link. */
  videoUrl?: string | null;
  /** Where the article's "Read Article" link goes. At most one of this and `document`. */
  externalUrl?: string | null;
  /** An uploaded PDF (`kind: document`) that "Read Article" opens. */
  document?: Types.ObjectId | null;
  categories: InsightCategory[];
  practiceAreas: Types.ObjectId[];
  /** Topics beside the practice areas (ADR-155). */
  topics?: Types.ObjectId[];
  /** Null means the firm itself is the author, not a missing value. */
  author?: Types.ObjectId | null;
  /** A writer with no attorney profile (ADR-060). At most one of this and `author`. */
  authorName?: string | null;
  /** The named writer's photo (ADR-064). Not set alongside `author`. */
  authorPhoto?: Types.ObjectId | null;
  /** Shown after the author, in order (ADR-064). */
  coAuthors?: IInsightCoAuthor[];
  coverImage?: Types.ObjectId | null;
  /** Photos and videos shown with the story, in order (ADR-072). */
  gallery?: Types.ObjectId[];
  featured: boolean;
  /** "Show on Home" (ADR-133). */
  showOnHome?: boolean;
  /** Set when the record came from a content import (ADR-059). */
  legacy?: ILegacyImport | null;
}
