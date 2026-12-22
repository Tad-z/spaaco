import type { LegalPage, LegalPageAdmin, LegalPageListItem, LegalSection } from '../types/api.js';
import { toDraftState } from './draft-state.serializer.js';
import type { ILegalPage } from '../interfaces/legal-page.interface.js';
import type { ContentStatus } from '../constants/enums.js';
import { CONTENT_STATUSES } from '../constants/enums.js';
import { numberLegalSections, withPlainReferences } from '../helpers/legal-sections.helper.js';
import type { StoredSingleton } from './admin-singleton.serializer.js';

const ISO = (value: unknown): string =>
  value instanceof Date
    ? value.toISOString()
    : typeof value === 'string'
      ? value
      : new Date(0).toISOString();

const isoOrNull = (value: unknown): string | null =>
  value === null || value === undefined ? null : ISO(value);

const isStatus = (value: unknown): value is ContentStatus =>
  (CONTENT_STATUSES.values as readonly unknown[]).includes(value);

/**
 * Sections as stored. The write schema validated them, so only their being a
 * list is checked; a page from before ADR-089 has none.
 */
const sectionsOf = (value: unknown): LegalSection[] =>
  Array.isArray(value) ? (value as LegalSection[]) : [];

/** A stored legal page that is not what the model guarantees is a fault, not a payload. */
class MalformedLegalPageError extends Error {
  constructor(field: string) {
    super(`Legal page document has an invalid "${field}"`);
    this.name = 'MalformedLegalPageError';
  }
}

/**
 * The public page. `body` is the whole page as HTML, as before; `sections`
 * the same content numbered, for a contents list (ADR-089). `updatedAt` is
 * the "Last updated" date: when this version was published.
 */
export const toLegalPage = (page: ILegalPage): LegalPage => ({
  key: page.key,
  title: page.title,
  body: page.body,
  sections: numberLegalSections(sectionsOf(page.sections)),
  noindex: page.noindex !== false,
  updatedAt: ISO(page.publishedAt ?? page.updatedAt),
});

/**
 * The editable shape. Minus `id`, `key`, `revision`, `updatedAt`, `draftState`
 * and `publishedAt`, it is a valid PUT body — `status` included, since that is
 * how a legal page is published or withdrawn (ADR-057).
 *
 * The singleton service hands over plain values, so each field is narrowed
 * rather than cast: the return type stays checked against the contract.
 */
export function toAdminLegalPage(doc: StoredSingleton): LegalPageAdmin {
  const { key, status, title, body, revision } = doc;

  if (typeof key !== 'string') throw new MalformedLegalPageError('key');
  if (!isStatus(status)) throw new MalformedLegalPageError('status');
  if (typeof title !== 'string') throw new MalformedLegalPageError('title');
  if (typeof body !== 'string') throw new MalformedLegalPageError('body');
  if (typeof revision !== 'number') throw new MalformedLegalPageError('revision');

  return {
    id: String(doc._id),
    key,
    revision,
    draftState: toDraftState(doc),
    status,
    title,
    body,
    // Old cross-reference tokens read as plain text, so the next save stores it (ADR-153).
    sections: withPlainReferences(sectionsOf(doc.sections)),
    noindex: doc.noindex !== false,
    publishedAt: isoOrNull(doc.publishedAt),
    updatedAt: ISO(doc.updatedAt),
  };
}

/** One row of the Terms & Privacy list (ADR-089). */
export function toLegalPageListItem(doc: StoredSingleton): LegalPageListItem {
  const page = toAdminLegalPage(doc);
  return {
    key: page.key,
    title: page.title,
    status: page.status,
    sectionCount: page.sections.length,
    noindex: page.noindex,
    publishedAt: page.publishedAt,
    draftState: page.draftState,
  };
}
