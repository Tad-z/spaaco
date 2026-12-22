import type { Types } from 'mongoose';
import { LegalPage } from '../models/index.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors.js';
import { copySectionBlocks } from '../helpers/legal-sections.helper.js';
import { publishedFilter } from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import type { ILegalPage } from '../interfaces/legal-page.interface.js';
import type { LegalSection } from '../types/api.js';
import { LEGAL_TEMPLATES } from '../constants/legal-templates.js';
import { legalPageWriteSchema } from '../validators/legal-page.validator.js';
import type { LegalPageCreateInput } from '../validators/legal-page.validator.js';
import { record } from './audit.service.js';
import { invalidateEntity } from './cache.service.js';
import { getSingleton, legalPageConfig } from './singleton.service.js';
import type { SingletonDoc } from './singleton.service.js';

/**
 * A legal page, published only (ADR-057).
 *
 * Any key that names no page is a 404: the route takes any slug, so the
 * answer to an unknown one is "not here", not "malformed".
 */
export async function getLegalPage(key: string, options: PreviewOptions = {}): Promise<ILegalPage> {
  const page = await LegalPage.findOne({
    key,
    ...publishedFilter(options),
  }).lean<ILegalPage | null>();
  if (!page) throw new NotFoundError('Legal page');

  return page;
}

/** Every legal page as an editor sees it (its draft, when there is one), by title. */
export async function listLegalPages(): Promise<SingletonDoc[]> {
  const pages = await LegalPage.find().select('key').sort({ title: 1 }).lean<{ key: string }[]>();
  return Promise.all(pages.map((page) => getSingleton(legalPageConfig(page.key))));
}

/**
 * The template's sections with another page's section text copied into one
 * of them (L5, ADR-137). The source is the live page.
 */
async function withCopiedText(
  sections: object[],
  copy: LegalPageCreateInput['copy']
): Promise<object[]> {
  if (copy === undefined) return sections;
  const source = await LegalPage.findOne({ key: copy.from })
    .select('sections')
    .lean<{ sections?: LegalSection[] } | null>();
  if (!source) throw new NotFoundError('Legal page to copy from');

  const blocks = copySectionBlocks(source.sections ?? [], copy.section);
  const target = sections[copy.into - 1];
  if (blocks === null || target === undefined) {
    throw new ValidationError('Nothing to copy there', [
      ...(blocks === null
        ? [{ path: 'copy.section', message: 'no such section on that page' }]
        : []),
      ...(target === undefined
        ? [{ path: 'copy.into', message: `the new page has ${String(sections.length)} sections` }]
        : []),
    ]);
  }

  return sections.map((section, index) =>
    index === copy.into - 1 ? { ...section, blocks } : section
  );
}

/**
 * A new legal page from the template (ADR-089): a draft, hidden from search
 * engines, so nothing reaches the site until it is published.
 */
export async function createLegalPage(
  input: LegalPageCreateInput,
  actorId: Types.ObjectId | null
): Promise<SingletonDoc> {
  if (await LegalPage.exists({ key: input.key })) {
    throw new ConflictError('A legal page with this address already exists', [
      { path: 'key', message: 'already in use' },
    ]);
  }

  const doc = legalPageWriteSchema.parse({
    status: 'draft',
    title: input.title,
    noindex: true,
    sections: await withCopiedText([...LEGAL_TEMPLATES[input.template]], input.copy),
  });

  try {
    await LegalPage.create({ key: input.key, ...doc });
  } catch (error) {
    // Somebody created the same key between the check and the insert.
    if ((error as { code?: unknown }).code === 11000) {
      throw new ConflictError('A legal page with this address already exists', [
        { path: 'key', message: 'already in use' },
      ]);
    }
    throw error;
  }

  invalidateEntity('legalPage', input.key);
  await record({
    actor: actorId,
    action: 'legalPage.create',
    entity: 'LegalPage',
    meta: { key: input.key, template: input.template },
  });

  return getSingleton(legalPageConfig(input.key));
}

/**
 * A PUT that would put a legal page live or take it down needs
 * `publish_pages`, like the publish route (ADR-153).
 * Editing a published page only stages a draft, so that stays open.
 */
export async function assertLegalStatusChangeAllowed(
  key: string,
  nextStatus: unknown,
  canPublish: boolean
): Promise<void> {
  // A missing or malformed status is the write schema's 400, not a 403.
  if (canPublish || typeof nextStatus !== 'string') return;
  const current = await getSingleton(legalPageConfig(key));
  if (current.status !== nextStatus) {
    throw new ForbiddenError(
      'Only someone who can publish pages can publish or withdraw a legal page'
    );
  }
}
