import mongoose from 'mongoose';
import type { Model, Types } from 'mongoose';
import { AuditLog } from '../models/index.js';
import { PAGE_KEYS } from '../constants/enums.js';
import { logger } from '../core/logger.js';
import { toSkip } from '../helpers/pagination.helper.js';
import type { IAuditChange, IAuditLog } from '../interfaces/audit-log.interface.js';
import type { IUser } from '../interfaces/user.interface.js';

/**
 * The audit trail.
 *
 * Recording must never break the action being recorded: a failed write is
 * logged and swallowed, because refusing to publish an insight because the
 * audit collection hiccuped would be worse than a missing line.
 *
 * `meta` must never carry personal data. Submission entries record the
 * reference, not the submitter.
 *
 * Entries are only ever added: nothing edits or deletes one (ADR-149).
 */

export interface AuditEntry {
  readonly actor?: Types.ObjectId | null;
  readonly action: string;
  readonly entity: string;
  readonly entityId?: Types.ObjectId | null;
  readonly meta?: Record<string, unknown>;
  readonly ipHash?: string | null;
  /** Settings, users and roles: old and new values (ADR-149). */
  readonly changes?: readonly IAuditChange[] | null;
  /** Pages and content: the fields that changed (ADR-149). */
  readonly changedFields?: readonly string[] | null;
  /** The version a publish created. */
  readonly version?: number | null;
}

export async function record(entry: AuditEntry): Promise<void> {
  try {
    await write(entry);
  } catch (error: unknown) {
    logger.error({ err: error, action: entry.action }, 'failed to write an audit entry');
  }
}

/**
 * Record it, or fail the action being recorded.
 *
 * For almost everything, swallowing a failed audit write is right: refusing to
 * publish an insight because the audit collection hiccuped would be worse than
 * a missing line. Handing over a CV is the exception — the trail is the only
 * thing that makes the disclosure accountable, so if it cannot be written the
 * disclosure must not happen.
 */
export async function recordOrThrow(entry: AuditEntry): Promise<void> {
  await write(entry);
}

async function write(entry: AuditEntry): Promise<void> {
  await AuditLog.create({
    actor: entry.actor ?? null,
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    meta: entry.meta ?? {},
    ipHash: entry.ipHash ?? null,
    ...(entry.changes ? { changes: entry.changes } : {}),
    ...(entry.changedFields ? { changedFields: entry.changedFields } : {}),
    version: entry.version ?? null,
    at: new Date(),
  });
}

export type AuditLogWithActor = Omit<IAuditLog, 'actor'> & {
  actor: Pick<IUser, '_id' | 'username' | 'name'> | null;
};

export interface ListAuditOptions {
  readonly action?: string;
  readonly actor?: string;
  readonly page: number;
  readonly pageSize: number;
}

export async function listAuditLogs(
  options: ListAuditOptions
): Promise<{ items: AuditLogWithActor[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (options.action !== undefined) filter.action = options.action;
  if (options.actor !== undefined) filter.actor = options.actor;

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actor', 'username name')
      .sort({ at: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<AuditLogWithActor[]>(),
    AuditLog.countDocuments(filter),
  ]);

  return { items, total };
}

export interface ListActivityOptions {
  readonly actor?: string | undefined;
  readonly entity?: string | undefined;
  readonly from?: Date | undefined;
  readonly to?: Date | undefined;
  readonly page: number;
  readonly pageSize: number;
}

export type ActivityItem = AuditLogWithActor & { title: string | null };

/** The activity log (ADR-149): every entry, newest first, filtered. */
export async function listActivity(
  options: ListActivityOptions
): Promise<{ items: ActivityItem[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (options.actor !== undefined) filter.actor = options.actor;
  if (options.entity !== undefined) filter.entity = options.entity;
  if (options.from !== undefined || options.to !== undefined) {
    filter.at = {
      ...(options.from === undefined ? {} : { $gte: options.from }),
      ...(options.to === undefined ? {} : { $lte: options.to }),
    };
  }

  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actor', 'username name')
      .sort({ at: -1, _id: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<AuditLogWithActor[]>(),
    AuditLog.countDocuments(filter),
  ]);

  const titles = await titlesFor(items);
  return {
    items: items.map((item) => ({ ...item, title: titleOf(item, titles) })),
    total,
  };
}

/** Fields a record may be called by, in the order tried. */
const NAME_FIELDS = 'title name question firstName lastName';

const metaKey = (item: AuditLogWithActor): unknown =>
  (item.meta as Record<string, unknown> | undefined)?.key;

/** A page is named by its label; anything else by its record's name now. */
function titleOf(item: AuditLogWithActor, titles: Map<string, string>): string | null {
  if (item.entity === 'Page') {
    const key = metaKey(item);
    return typeof key === 'string' && key in PAGE_KEYS.labels
      ? PAGE_KEYS.labels[key as keyof typeof PAGE_KEYS.labels]
      : null;
  }
  return item.entityId ? (titles.get(item.entityId.toString()) ?? null) : null;
}

/**
 * The current names of the records a page of entries is about (ADR-165): one
 * query per kind of record, so older entries read with today's titles too.
 */
async function titlesFor(items: readonly AuditLogWithActor[]): Promise<Map<string, string>> {
  const idsByModel = new Map<string, Types.ObjectId[]>();
  for (const item of items) {
    if (!item.entityId || item.entity === 'Page' || item.entity === 'Settings') continue;
    if (!mongoose.modelNames().includes(item.entity)) continue;
    idsByModel.set(item.entity, [...(idsByModel.get(item.entity) ?? []), item.entityId]);
  }

  const titles = new Map<string, string>();
  await Promise.all(
    [...idsByModel].map(async ([name, ids]) => {
      const model = mongoose.model(name) as unknown as Model<unknown>;
      const docs = await model
        .find({ _id: { $in: ids } })
        .select(NAME_FIELDS)
        .lean<Record<string, unknown>[]>();
      for (const doc of docs) {
        const title = nameOf(doc);
        if (title !== null) titles.set(String(doc._id), title);
      }
    })
  );
  return titles;
}

function nameOf(doc: Record<string, unknown>): string | null {
  for (const field of ['title', 'name', 'question'] as const) {
    const value = doc[field];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  const full = [doc.firstName, doc.lastName].filter((part) => typeof part === 'string').join(' ');
  return full.trim() === '' ? null : full;
}
