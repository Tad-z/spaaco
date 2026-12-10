import type { IContentFields } from './common.interface.js';
import type { FAQ_PLACES } from '../constants/enums.js';

export type FaqPlace = (typeof FAQ_PLACES)[number];

/** One accordion item in the site-wide FAQ section. */
export interface IFaq extends IContentFields {
  question: string;
  /** Sanitised HTML. */
  answer: string;
  /** The pages that show it; null or absent, every page with FAQs (ADR-102). */
  showOn?: FaqPlace[] | null;
}
