import type { Types } from 'mongoose';
import { NotFoundError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import { toSkip } from '../helpers/pagination.helper.js';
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
}

/** How many times to retry when two publishes of one record race for a number. */
const ATTEMPTS = 3;

/**
 * Store a snapshot under the record's next number.
 *
 * The unique `{ entity, key, number }` index settles a race: the loser reads
 * the new highest number and tries again. A history write that still fails is
 * logged, not thrown, because the publish it describes has already happened.
 */
export async function recordVersion(input: RecordVersionInput): Promise<void> {
  const data = toPlainJson(input.data) as Record<string, unknown>;

  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const latest = await Version.findOne({ entity: input.entity, key: input.key })
      .sort({ number: -1 })
      .select('number')
      .lean<{ number: number } | null>();

    try {
      await Version.create({
        entity: input.entity,
        key: input.key,
        number: (latest?.number ?? 0) + 1,
        data,
        publishedBy: input.actorId ?? null,
        publishedAt: new Date(),
        note: input.note ?? null,
      });
      return;
    } catch (error) {
      if ((error as { code?: unknown }).code !== 11000) {
        logger.error({ err: error, entity: input.entity }, 'could not record a version');
        return;
      }
    }
  }

  logger.error({ entity: input.entity }, 'could not record a version after retries');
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
      .select('-data')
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
