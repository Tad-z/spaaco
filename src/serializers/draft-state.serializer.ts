import type { DraftState } from '../types/api.js';

/**
 * The `draftState` the services attach to an admin read (ADR-075), or "no
 * draft" for a document read without one. Narrowed field by field, so a
 * stray value can never reach the contract.
 */
export function toDraftState(doc: Record<string, unknown>): DraftState {
  const value = doc.draftState as Partial<DraftState> | undefined;
  const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

  return {
    hasDraft: value?.hasDraft === true,
    savedAt: text(value?.savedAt),
    savedBy: text(value?.savedBy),
    scheduledFor: text(value?.scheduledFor),
  };
}
