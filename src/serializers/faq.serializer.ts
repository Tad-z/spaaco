import type { Faq } from '../types/api.js';
import type { FaqPlace } from '../interfaces/faq.interface.js';

export interface FaqSource {
  _id: { toString: () => string };
  question: string;
  answer: string;
  showOn?: FaqPlace[] | null;
}

export const toFaq = (faq: FaqSource): Faq => ({
  id: faq._id.toString(),
  question: faq.question,
  answer: faq.answer,
  showOn: faq.showOn ? [...faq.showOn] : null,
});
