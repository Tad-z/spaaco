import type { Types } from 'mongoose';
import { NotFoundError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import { toSkip } from '../helpers/pagination.helper.js';
import { summariseChange } from '../helpers/version-summary.helper.js';
import { Version } from '../models/index.js';
import type { IVersion } from '../interfaces/version.interface.js';
import type { IUser } from '../interfaces/user.interface.js';

/**
 * Version history (ADR-076): a snapshot of a record each time it is published.
 *
 * This file only keeps the history. The services that publish call
 * `recordVersion` after the live record has changed, and restoring lives in
 * `version-restore.service.ts`, which goes back through their save paths.
 */

export type VersionActor = Pick<IUser, '_id' | 'username' | 'name'>;

export type VersionDoc = Omit<IVersion, 'publishedBy'> & {
  _id: Types.ObjectId;
  publishedBy: VersionActor | null;
};

export interface RecordVersionInput {
  readonly entity: string;
  readonly key: string;
  readonly data: Record<string, unknown>;
  readonly actorId?: Types.ObjectId | null;
  readonly note?: string | null;
  /** When it went live; now, unless a starting version dates an older publish (ADR-164). */
  readonly publishedAt?: Date;
}

/** How many times to retry when two publishes of one record race for a number. */
const ATTEMPTS = 3;

/**
 * Store a snapshot under the record's next number, labelled with the note
 * given or, without one, with what changed (ADR-136).
 *
 * The unique `{ entity, key, number }` index settles a race: the loser reads
 * the new highest number and tries again. A history write that still fails is
 * logged, not thrown, because the publish it describes has already happened.
 * Returns the number stored, or null when none was.
 */
export async function recordVersion(input: RecordVersionInput): Promise<number | null> {
  const data = toPlainJson(input.data) as Record<string, unknown>;
  const note = input.note ?? (await automaticNote(input.entity, input.key, data));

  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const latest = await Version.findOne({ entity: input.entity, key: input.key })
      .sort({ number: -1 })
      .select('number')
      .lean<{ number: number } | null>();

    const number = (latest?.number ?? 0) + 1;
    try {
      await Version.create({
        entity: input.entity,
        key: input.key,
        number,
        data,
        publishedBy: input.actorId ?? null,
        publishedAt: input.publishedAt ?? new Date(),
        note,
      });
      return number;
    } catch (error) {
      if ((error as { code?: unknown }).code !== 11000) {
        logger.error({ err: error, entity: input.entity }, 'could not record a version');
        return null;
      }
    }
  }

  logger.error({ entity: input.entity }, 'could not record a version after retries');
  return null;
}

/** With no note given, label the publish by what changed since the last (ADR-136). */
async function automaticNote(
  entity: string,
  key: string,
  data: Record<string, unknown>
): Promise<string | null> {
  const previous = await Version.findOne({ entity, key })
    .sort({ number: -1 })
    .select('data')
    .lean<{ data: Record<string, unknown> } | null>();
  return summariseChange(previous?.data ?? null, data);
}

export async function listVersions(
  entity: string,
  key: string,
  page: number,
  pageSize: number
): Promise<{ items: VersionDoc[]; total: number }> {
  const filter = { entity, key };
  const [items, total] = await Promise.all([
    Version.find(filter)
      // A legal version lists how many sections it had (L4, ADR-137): only their ids are read.
      .select(
        entity === 'legalPage'
          ? 'entity key number publishedBy publishedAt note data.sections.id'
          : '-data'
      )
      .sort({ number: -1 })
      .skip(toSkip(page, pageSize))
      .limit(pageSize)
      .populate('publishedBy', 'username name')
      .lean<VersionDoc[]>(),
    Version.countDocuments(filter),
  ]);
  return { items, total };
}

export async function getVersion(entity: string, key: string, number: number): Promise<VersionDoc> {
  const version = await Version.findOne({ entity, key, number })
    .populate('publishedBy', 'username name')
    .lean<VersionDoc | null>();
  if (!version) throw new NotFoundError('Version');
  return version;
}
