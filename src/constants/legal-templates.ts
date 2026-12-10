import type { LegalTemplate } from '../types/api.js';

/**
 * The legal template's starting sections (ADR-089), in the write shape: the
 * write schema assigns ids and renders the body.
 *
 * Headings only, from the design's suggested Cookie Policy (L5). The wording
 * is the firm's to write, so each section starts with a placeholder.
 */

const PENDING = { type: 'paragraph', html: '[PENDING FROM FIRM]' } as const;

export const LEGAL_TEMPLATES: Readonly<Record<LegalTemplate, readonly object[]>> = {
  cookie_policy: [
    { heading: 'What cookies are', blocks: [PENDING] },
    {
      heading: 'Cookies we use',
      blocks: [PENDING, { type: 'table', columns: ['Cookie', 'Purpose', 'How long'], rows: [] }],
    },
    { heading: 'Analytics cookies', blocks: [PENDING] },
    { heading: 'Managing cookies', blocks: [PENDING] },
    { heading: 'Changes to this Policy', blocks: [PENDING] },
    { heading: 'Contact us', blocks: [PENDING] },
  ],
  blank: [],
};
