import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { CONTENT_STATUSES } from '../constants/enums.js';
import { objectId, richText } from './common.validator.js';
import { sanitizeInline } from '../helpers/sanitize.helper.js';
import {
  inlineHtmlOf,
  legalTargets,
  refsIn,
  renderLegalSections,
} from '../helpers/legal-sections.helper.js';
import type { LegalSection } from '../types/api.js';

/** The longest legal body, in characters, before sanitising. */
export const LEGAL_BODY_MAX = 80_000;

const legalKey = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be lowercase kebab-case')
  .max(40);

/**
 * Legal pages (ADR-057, ADR-089).
 *
 * The key is a slug-shaped string rather than a list of names, on purpose: an
 * unknown key is a page that does not exist — a 404 — not a malformed request.
 */
export const legalKeyParams = z.object({ key: legalKey });

// --- sections (ADR-089) ---

const inline = z
  .string()
  .max(4000)
  .transform((value) => sanitizeInline(value));

/** A stable id for a section or clause; one left out is assigned. */
const partId = z
  .string()
  .regex(/^[a-z0-9]{1,24}$/, 'must be 1 to 24 lowercase letters or digits')
  .optional()
  .transform((value) => value ?? randomBytes(4).toString('hex'));

const paragraph = z.object({ type: z.literal('paragraph'), html: inline }).strict();
const bullets = z
  .object({ type: z.literal('bullets'), items: z.array(inline).min(1).max(50) })
  .strict();
const table = z
  .object({
    type: z.literal('table'),
    columns: z.array(z.string().trim().min(1).max(100)).min(1).max(6),
    rows: z.array(z.array(inline)).max(200),
  })
  .strict();
const clause = z
  .object({
    type: z.literal('clause'),
    id: partId,
    heading: z.string().trim().min(1).max(200).nullable(),
    blocks: z
      .array(z.discriminatedUnion('type', [paragraph, bullets]))
      .min(1)
      .max(20),
  })
  .strict();

const block = z.discriminatedUnion('type', [paragraph, bullets, table, clause]);

const section = z
  .object({
    id: partId,
    heading: z.string().trim().min(1).max(200),
    blocks: z.array(block).max(60),
  })
  .strict();

/**
 * Ids are unique within the page, table rows fit their columns, and every
 * cross-reference names a section or clause, so a reference can never point
 * at nothing on the live site.
 */
function checkSections(sections: readonly LegalSection[], ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  const targets = legalTargets(sections);

  sections.forEach((s, i) => {
    const ids = [s.id, ...s.blocks.flatMap((b) => (b.type === 'clause' ? [b.id] : []))];
    for (const id of ids) {
      if (seen.has(id)) {
        ctx.addIssue({ code: 'custom', path: ['sections', i], message: `id "${id}" is repeated` });
      }
      seen.add(id);
    }

    s.blocks.forEach((b, j) => {
      const path = ['sections', i, 'blocks', j];
      if (b.type === 'table' && b.rows.some((row) => row.length !== b.columns.length)) {
        ctx.addIssue({ code: 'custom', path, message: 'every row needs one cell per column' });
      }
      for (const id of inlineHtmlOf(b).flatMap(refsIn)) {
        if (!targets.has(id)) {
          ctx.addIssue({
            code: 'custom',
            path,
            message: `cross-reference to "${id}", which is not a section or clause of this page`,
          });
        }
      }
    });
  });
}

/**
 * The whole page, in the shape a PUT must supply. `status` is how it is
 * published. With sections, `body` is rebuilt from them, so it always says
 * what the contents list says; without, it is the page's HTML as written.
 *
 * An object schema at heart: the singleton service reads its keys to know
 * which fields belong to the document.
 */
export const legalPageWriteSchema = z
  .object({
    status: z.enum(CONTENT_STATUSES.values),
    title: z.string().trim().min(1).max(200),
    noindex: z.boolean().default(true),
    sections: z.array(section).max(60).default([]),
    // Kept under the 100 kb JSON body limit once escaped, so an oversized
    // page is a 400 naming the field rather than a bare 413.
    body: richText(LEGAL_BODY_MAX).default(''),
  })
  .strict()
  .superRefine((page, ctx) => {
    checkSections(page.sections, ctx);
  })
  .transform((page) =>
    page.sections.length === 0 ? page : { ...page, body: renderLegalSections(page.sections) }
  )
  .refine((page) => page.body.length <= LEGAL_BODY_MAX, {
    message: `the page is longer than ${String(LEGAL_BODY_MAX)} characters as HTML`,
    path: ['sections'],
  });

/** `POST /admin/legal`: a new page from the legal template (ADR-089). */
export const legalPageCreateSchema = z
  .object({
    key: legalKey,
    title: z.string().trim().min(1).max(200),
    template: z.enum(['cookie_policy', 'blank']),
    // Another page's section text, into one of the new page's sections (L5, ADR-137).
    copy: z
      .object({
        from: legalKey,
        section: z.string().regex(/^[a-z0-9]{1,24}$/),
        into: z.number().int().min(1),
      })
      .strict()
      .optional(),
  })
  .strict();

/** `POST /admin/legal/:key/approval` (ADR-090). */
export const legalApprovalSchema = z
  .object({
    approverId: objectId,
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

/** `POST /admin/legal/:key/approval/send-back`. */
export const legalSendBackSchema = z
  .object({ note: z.string().trim().max(1000).nullable().optional() })
  .strict();

export type LegalKeyParams = z.infer<typeof legalKeyParams>;
export type LegalPageWriteInput = z.infer<typeof legalPageWriteSchema>;
export type LegalPageCreateInput = z.infer<typeof legalPageCreateSchema>;
export type LegalApprovalInput = z.infer<typeof legalApprovalSchema>;
export type LegalSendBackInput = z.infer<typeof legalSendBackSchema>;
