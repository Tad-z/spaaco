import type { Types } from 'mongoose';
import type { AuditActor, VersionSummary } from '../types/api.js';
import type { IUser } from '../interfaces/user.interface.js';

/**
 * Version history entries (ADR-076). The content half of a version detail is
 * shaped by the record's own admin serializer, so a version reads exactly as
 * an admin GET of the record did when it was published.
 */

export interface VersionSource {
  readonly number: number;
  readonly publishedAt: Date;
  readonly publishedBy: Pick<IUser, '_id' | 'username' | 'name'> | null;
  readonly note?: string | null;
  readonly data?: Record<string, unknown>;
}

/** Who did it, or null when nobody signed in did or the account is gone. */
export const toActor = (
  user: { _id: Types.ObjectId; username: string; name: string } | null | undefined
): AuditActor | null =>
  user ? { id: user._id.toString(), username: user.username, name: user.name } : null;

/** How many sections a legal version had (L4, ADR-137); absent for other records. */
const sectionCount = (data: Record<string, unknown> | undefined): { sectionCount?: number } =>
  Array.isArray(data?.sections) ? { sectionCount: data.sections.length } : {};

const summaryOf = (version: VersionSource): VersionSummary => ({
  number: version.number,
  publishedAt: version.publishedAt.toISOString(),
  publishedBy: toActor(version.publishedBy),
  note: version.note ?? null,
});

/** A history entry; the list reads only a legal version's section ids from its data. */
export const toVersionSummary = (version: VersionSource): VersionSummary => ({
  ...summaryOf(version),
  ...sectionCount(version.data),
});

/** A version with its content, which the caller has shaped. */
export const toVersionDetail = <T>(
  version: VersionSource,
  data: T
): VersionSummary & { data: T } => ({ ...summaryOf(version), data });
