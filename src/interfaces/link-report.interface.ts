import type { BrokenLinkReason } from '../types/api.js';

/** One place a link appears: a record and the field holding it. */
export interface ILinkPlace {
  collection: string;
  id: string;
  label: string;
  field: string;
}

export interface IBrokenLink {
  url: string;
  reason: BrokenLinkReason;
  places: ILinkPlace[];
}

/**
 * The nightly broken-links report (ADR-097): one document, replaced on each
 * run. Unused files are not stored here; they are worked out when asked.
 */
export interface ILinkReport {
  key: 'media';
  checkedAt: Date;
  /** External links the run had to leave unchecked, past the per-run cap. */
  skipped: number;
  brokenLinks: IBrokenLink[];
}
