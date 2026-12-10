import type { Types } from 'mongoose';
import type { ContentStatus } from '../constants/enums.js';
import type { LegalSection } from '../types/api.js';

/**
 * A change sent for approval (ADR-090). Names are kept as they were when it
 * was sent, so the request reads the same if an account is renamed.
 */
export interface ILegalApproval {
  approver: Types.ObjectId;
  approverName: string;
  requestedBy: Types.ObjectId | null;
  requestedByName: string | null;
  note: string | null;
  requestedAt: Date;
}

/**
 * A legal page: the Terms of Use, the Privacy Policy, or one added from the
 * legal template (ADR-057, ADR-089).
 *
 * A singleton per key, like a page, but with a status: a draft legal page is a
 * 404 on the public site.
 */
export interface ILegalPage {
  key: string;
  title: string;
  /**
   * Sanitised HTML. Rendered from `sections` when there are any; a page not
   * yet converted keeps its HTML as written.
   */
  body: string;
  /** Numbered by position, never stored with numbers (ADR-089). */
  sections: LegalSection[];
  /** Hidden from search engines; true unless the firm says otherwise. */
  noindex?: boolean;
  /** When the live version was published: the "Last updated" date. */
  publishedAt?: Date | null;
  /** The change waiting for approval, if any; cleared on publish or send-back. */
  approval?: ILegalApproval | null;
  status: ContentStatus;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}
