import type { Types } from 'mongoose';
import type { RedirectSource, RedirectType } from '../types/api.js';

/** Visits on one UTC day, `YYYY-MM-DD`. */
export interface IRedirectHit {
  day: string;
  count: number;
}

/**
 * An old link and where it now goes (ADR-083). `from` is a normalised path,
 * unique; `to` is a site path or an http(s) URL. `hits` keeps the last 30
 * days that had a visit, oldest first.
 */
export interface IRedirect {
  _id: Types.ObjectId;
  from: string;
  to: string;
  type: RedirectType;
  source: RedirectSource;
  note?: string | null;
  hits: IRedirectHit[];
  createdBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}
