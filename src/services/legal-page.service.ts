import { Types } from 'mongoose';
import { LegalPage, User } from '../models/index.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors.js';
import { copySectionBlocks } from '../helpers/legal-sections.helper.js';
import { publishedFilter } from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import type { ILegalPage } from '../interfaces/legal-page.interface.js';
import type { LegalSection } from '../types/api.js';
import { LEGAL_TEMPLATES } from '../constants/legal-templates.js';
import { legalPageWriteSchema } from '../validators/legal-page.validator.js';
import type {
  LegalApprovalInput,
  LegalPageCreateInput,
} from '../validators/legal-page.validator.js';
import type { ILegalApproval } from '../interfaces/legal-page.interface.js';
import { withPermissions } from './role.service.js';
import { notify } from './notification.service.js';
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

// --- approval (ADR-090) ---

export interface Approver {
  readonly id: string;
  readonly name: string;
}

async function assertLegalPage(key: string): Promise<{ title: string }> {
  const page = await LegalPage.findOne({ key }).select('title').lean<{ title: string } | null>();
  if (!page) throw new NotFoundError('Legal page');
  return page;
}

/** Who may approve a legal page: active accounts that can publish it. */
export async function listLegalApprovers(key: string): Promise<Approver[]> {
  await assertLegalPage(key);
  const users = await User.find({ isActive: true, invitePending: { $ne: true } })
    .select('name role')
    .sort({ name: 1 })
    .lean<{ _id: Types.ObjectId; name: string; role: string }[]>();

  return (await withPermissions(users))
    .filter((user) => user.permissions.includes('publish_pages'))
    .map((user) => ({ id: user._id.toHexString(), name: user.name }));
}

const userName = async (id: Types.ObjectId): Promise<string | null> =>
  (await User.findById(id).select('name').lean<{ name: string } | null>())?.name ?? null;

/**
 * Send the page's changes to an approver with a note. It replaces any request
 * already waiting; the page goes live only when someone who can publish it
 * publishes it.
 */
export async function requestLegalApproval(
  key: string,
  input: LegalApprovalInput,
  actorId: Types.ObjectId
): Promise<SingletonDoc> {
  const page = await assertLegalPage(key);
  const approver = (await listLegalApprovers(key)).find((user) => user.id === input.approverId);
  if (!approver) {
    throw new ValidationError('The approver cannot publish legal pages', [
      { path: 'approverId', message: 'not an active account with publish_pages' },
    ]);
  }

  const approval: ILegalApproval = {
    approver: new Types.ObjectId(approver.id),
    approverName: approver.name,
    requestedBy: actorId,
    requestedByName: await userName(actorId),
    note: input.note ?? null,
    requestedAt: new Date(),
  };
  await LegalPage.updateOne({ key }, { $set: { approval } }, { runValidators: true });

  await record({
    actor: actorId,
    action: 'legalPage.requestApproval',
    entity: 'LegalPage',
    meta: { key, approver: approver.id },
  });
  await notify('legal_approval', {
    userIds: [approval.approver],
    key,
    title: page.title,
    note: approval.note,
    sentBack: false,
  });

  return getSingleton(legalPageConfig(key));
}

/** Send the changes back unpublished, telling whoever asked. They stay as a draft. */
export async function sendBackLegalApproval(
  key: string,
  note: string | null,
  actorId: Types.ObjectId
): Promise<SingletonDoc> {
  const page = await LegalPage.findOne({ key })
    .select('title approval')
    .lean<{ title: string; approval?: ILegalApproval | null } | null>();
  if (!page) throw new NotFoundError('Legal page');
  if (!page.approval) throw new ConflictError('Nothing is waiting for approval');

  await LegalPage.updateOne({ key }, { $set: { approval: null } });

  await record({
    actor: actorId,
    action: 'legalPage.sendBack',
    entity: 'LegalPage',
    meta: { key },
  });
  if (page.approval.requestedBy) {
    await notify('legal_approval', {
      userIds: [page.approval.requestedBy],
      key,
      title: page.title,
      note,
      sentBack: true,
    });
  }

  return getSingleton(legalPageConfig(key));
}

/**
 * Publishing a legal page is approving it (ADR-090), so a PUT that would put
 * it live or take it down needs `publish_pages`, like the publish route.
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
    throw new ForbiddenError('Only an approver can publish or withdraw a legal page');
  }
}
