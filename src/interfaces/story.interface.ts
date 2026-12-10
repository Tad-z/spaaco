import type { Types } from 'mongoose';
import type { IContentFields, ISeo } from './common.interface.js';

/** A gallery photo and its caption (ADR-121). The first photo is the cover. */
export interface IStoryPhoto {
  image: Types.ObjectId;
  caption?: string | null;
}

/** An uploaded MP4 or a YouTube, Instagram, LinkedIn or Facebook link, never both. */
export interface IStoryVideo {
  video?: Types.ObjectId | null;
  url?: string | null;
  poster?: Types.ObjectId | null;
  caption?: string | null;
}

export interface IStoryLink {
  label: string;
  url: string;
}

/** One impact figure; stories' figures with the same label add up to the page totals. */
export interface IStoryFigure {
  label: string;
  value: number;
}

/** A report to download; its link text is the document's title. */
export interface IStoryDownload {
  document: Types.ObjectId;
}

/** A Responsible Business story: one page at `/responsible-business/{slug}` (ADR-121). */
export interface IStory extends IContentFields {
  title: string;
  startDate?: Date | null;
  endDate?: Date | null;
  location?: string | null;
  causes: Types.ObjectId[];
  coverImage?: Types.ObjectId | null;
  summary?: string | null;
  body?: string | null;
  gallery: IStoryPhoto[];
  videos: IStoryVideo[];
  links: IStoryLink[];
  partners: Types.ObjectId[];
  impact: IStoryFigure[];
  people: Types.ObjectId[];
  downloads: IStoryDownload[];
  seo?: ISeo | null;
}
