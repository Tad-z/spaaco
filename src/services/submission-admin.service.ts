import type { FilterQuery, Model, Types } from 'mongoose';
import { NotFoundError } from '../core/errors.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { Enquiry, Message } from '../models/index.js';
import { record } from './audit.service.js';
import type { MessageStatus, SubmissionStatus } from '../types/api.js';
import type {
  PopulatedEnquiry,
  PopulatedMessage,
} from '../interfaces/populated-submission.interface.js';

/**
 * Reading and handling submissions.
 *
 * Every single-record read writes an audit entry before the data is returned.
 * These are the only endpoints that disclose a named person's details, and the
 * NDPA question the firm may one day have to answer is "who looked at this?" —
 * which is unanswerable unless it was recorded at the time.
 */

/**
 * Which populated shape each kind returns.
 *
 * A mapped type rather than one loose `Record`: the serializers type-check
 * against the contract only if what reaches them is typed, and a caller that
 * knows its kind then gets the right shape without narrowing.
 */
export interface SubmissionByKind {
  enquiry: PopulatedEnquiry;
  message: PopulatedMessage;
}

export type Kind = keyof SubmissionByKind;

export interface ActorContext {
  readonly actorId?: Types.ObjectId;
}

export interface ListOptions {
  readonly status?: string;
  /** Messages only: part of the name, email, subject or text (ADR-141). */
  readonly q?: string;
  readonly page: number;
  readonly pageSize: number;
}

/** The fields a reference is shown by; enough to label it, and no more. */
const POPULATE = {
  enquiry: [
    { path: 'practiceArea', select: 'slug title shortLabel' },
    { path: 'preferredOffice', select: 'slug name' },
    { path: 'assignedTo', select: 'name' },
  ],
  message: [
    { path: 'assignedTo', select: 'name' },
    { path: 'office', select: 'slug name' },
    { path: 'forwards.office', select: 'slug name' },
  ],
} as const;

const MODELS: Record<Kind, Model<unknown>> = {
  enquiry: Enquiry as unknown as Model<unknown>,
  message: Message as unknown as Model<unknown>,
};

const LABELS: Record<Kind, string> = {
  enquiry: 'Enquiry',
  message: 'Message',
};

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listSubmissions<K extends Kind>(
  kind: K,
  options: ListOptions,
  context: ActorContext = {}
): Promise<{ items: SubmissionByKind[K][]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (options.status !== undefined) filter.status = options.status;
  if (options.q !== undefined) {
    const pattern = new RegExp(escapeRegex(options.q), 'i');
    filter.$or = ['fullName', 'email', 'subject', 'message'].map((field) => ({
      [field]: pattern,
    }));
  }

  const model = MODELS[kind];

  const [items, total] = await Promise.all([
    model
      .find(filter as FilterQuery<unknown>)
      .populate([...POPULATE[kind]])
      .sort({ createdAt: -1, _id: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<SubmissionByKind[K][]>(),
    model.countDocuments(filter as FilterQuery<unknown>),
  ]);

  // A list is audited too. Its rows carry the same names, addresses and matter
  // summaries a detail view does, so "who read this?" would otherwise be
  // answerable for one record and not for a hundred of them at once. The entry
  // records the page and filter, never the contents.
  await record({
    action: `${kind}.list`,
    entity: kind,
    actor: context.actorId ?? null,
    meta: {
      page: options.page,
      pageSize: options.pageSize,
      status: options.status ?? 'any',
      // Whether a search was used, never its text: it is part of someone's name.
      searched: options.q !== undefined,
      returned: items.length,
    },
  });

  return { items, total };
}

/**
 * One submission, and the audit entry that says who read it.
 *
 * The entry is written *before* the document is returned, so a crash between
 * the two leaves a record of an access that may have happened rather than
 * silently losing one that did.
 */
export async function getSubmission<K extends Kind>(
  kind: K,
  id: string,
  context: ActorContext = {}
): Promise<SubmissionByKind[K]> {
  const doc = await MODELS[kind]
    .findById(id)
    .populate([...POPULATE[kind]])
    .lean<SubmissionByKind[K] | null>();

  if (!doc) throw new NotFoundError(LABELS[kind]);

  await record({
    action: `${kind}.view`,
    entity: kind,
    entityId: doc._id,
    actor: context.actorId ?? null,
    // The reference identifies the record without repeating its contents.
    meta: { reference: doc.reference },
  });

  return doc;
}

export interface SubmissionPatch {
  readonly status?: SubmissionStatus | MessageStatus;
  readonly assignedTo?: string | null;
}

/**
 * Change how a submission is being handled.
 *
 * Only these fields exist here at all: what somebody typed into a form is a
 * record of what they sent, and the firm editing it after the fact would
 * destroy the one thing that makes it evidence.
 */
export async function updateSubmission<K extends Kind>(
  kind: K,
  id: string,
  patch: SubmissionPatch,
  context: ActorContext = {}
): Promise<SubmissionByKind[K]> {
  const updated = await MODELS[kind]
    .findByIdAndUpdate(id, { $set: patch }, { new: true, runValidators: true })
    .populate([...POPULATE[kind]])
    .lean<SubmissionByKind[K] | null>();

  if (!updated) throw new NotFoundError(LABELS[kind]);

  // Who *read* an enquiry was answerable and who closed or reassigned it was
  // not — which is the half a partner is more likely to ask about. The field
  // names are recorded, never the values.
  await record({
    action: `${kind}.update`,
    entity: kind,
    entityId: updated._id,
    actor: context.actorId ?? null,
    meta: { changed: Object.keys(patch) },
  });

  return updated;
}
