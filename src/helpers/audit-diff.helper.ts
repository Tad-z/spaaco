import { toPlainJson } from './plain.helper.js';

/**
 * What changed between two versions of a record, for the activity log
 * (ADR-149). Top-level fields only: enough to say "the menu changed" and show
 * the old and new menu, without a deep diff.
 */

export interface FieldChange {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
}

/** Never stored, only named: passwords, tokens, secrets and hashes. */
const SECRET = /password|token|secret|hash|backupcode/i;

const plain = (value: unknown): unknown => toPlainJson(value) ?? null;
const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(plain(a)) === JSON.stringify(plain(b));

const keysOf = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[] | undefined
): string[] => fields?.slice() ?? [...new Set([...Object.keys(before), ...Object.keys(after)])];

/** The fields whose values differ. */
export function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields?: readonly string[]
): string[] {
  return keysOf(before, after, fields).filter((field) => !same(before[field], after[field]));
}

/** The fields whose values differ, with both values; secrets keep both null. */
export function fieldChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields?: readonly string[]
): FieldChange[] {
  return changedFields(before, after, fields).map((field) =>
    SECRET.test(field)
      ? { field, before: null, after: null }
      : { field, before: plain(before[field]), after: plain(after[field]) }
  );
}
