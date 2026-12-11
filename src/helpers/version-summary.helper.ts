/**
 * The automatic label of a publish in the version history (E3, ADR-136):
 * "Hero intro changed", "Stats changed", "Hero and Stats changed". It names
 * the top-level fields that differ from the previous version and, when only
 * one did, the one field inside it that did.
 */

/** Bookkeeping that changes on every publish, so never part of a label. */
const IGNORED = new Set([
  '_id',
  '__v',
  'id',
  'key',
  'revision',
  'status',
  'publishedAt',
  'createdAt',
  'updatedAt',
  'publishedBy',
  'updatedBy',
]);

/** `whyChooseUs` → `why choose us`. */
const words = (field: string): string => field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The keys of two records whose values differ, in the newer record's order. */
function changedKeys(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  ignore: ReadonlySet<string> = new Set()
): string[] {
  const keys = [...new Set([...Object.keys(after), ...Object.keys(before)])];
  return keys.filter((key) => !ignore.has(key) && !same(before[key], after[key]));
}

/** "A", "A and B", "A, B and C", or "A, B and 2 more". */
function listed(names: string[]): string {
  if (names.length <= 3) {
    return names.length === 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
  }
  return `${names.slice(0, 2).join(', ')} and ${String(names.length - 2)} more`;
}

/**
 * The label for a publish, or null when nothing a visitor sees changed.
 * `before` is the previous version's data, or null for the first publish.
 */
export function summariseChange(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>
): string | null {
  if (before === null) return 'First published';

  const changed = changedKeys(before, after, IGNORED);
  if (changed.length === 0) return null;

  const [only] = changed;
  if (changed.length === 1 && only !== undefined) {
    const was = before[only];
    const now = after[only];
    if (isRecord(was) && isRecord(now)) {
      const inner = changedKeys(was, now);
      const [field] = inner;
      if (inner.length === 1 && field !== undefined) {
        return `${capitalised(words(only))} ${words(field)} changed`;
      }
    }
  }

  return `${capitalised(listed(changed.map(words)))} changed`;
}
