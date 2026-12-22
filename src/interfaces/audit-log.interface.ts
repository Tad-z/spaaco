import type { Types } from 'mongoose';

/** One changed field with its old and new value (ADR-149). Secrets keep both null. */
export interface IAuditChange {
  field: string;
  before: unknown;
  after: unknown;
}

/**
 * A privileged action worth being able to reconstruct later: publishing,
 * deletes, media replacement, and every view of a submission or CV.
 *
 * `meta` must never carry personal data. A submission entry records the
 * reference, not the submitter.
 */
export interface IAuditLog {
  _id: Types.ObjectId;
  actor?: Types.ObjectId | null;
  action: string;
  entity: string;
  entityId?: Types.ObjectId | null;
  meta: Record<string, unknown>;
  /** Settings, users and roles: old and new values (ADR-149). */
  changes?: IAuditChange[] | null;
  /** Pages and content: the top-level fields that changed (ADR-149). */
  changedFields?: string[] | null;
  /** The version a publish created, for the comparison (ADR-149). */
  version?: number | null;
  /** Salted hash, never the raw address. */
  ipHash?: string | null;
  at: Date;
}
