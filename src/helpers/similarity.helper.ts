/**
 * Rough text similarity for the duplicate warning (ADR-094): the share of
 * meaningful words two texts have in common. No dependency, and good enough to
 * say "this may repeat a live post"; the editor decides.
 */

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'into',
  'its',
  'are',
  'was',
  'were',
  'has',
  'have',
  'not',
  'but',
  'what',
  'when',
  'who',
  'how',
  'why',
  'our',
  'their',
  'your',
  'under',
  'over',
  'between',
  'about',
  'does',
  'mean',
  'means',
  'update',
]);

/** Lowercase words of three letters or more, without stop words or tags. */
export function wordsOf(text: string): Set<string> {
  const plain = text.replace(/<[^>]*>/g, ' ').toLowerCase();
  const words = plain.match(/[a-z0-9]{3,}/g) ?? [];
  return new Set(words.filter((word) => !STOP_WORDS.has(word)));
}

/** Words in common over words in either: 0 (nothing shared) to 1 (the same words). */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/** A body's paragraphs worth comparing: eight words or more. */
export function paragraphsOf(html: string | null | undefined): Set<string>[] {
  if (!html) return [];
  return html
    .split(/<\/p>|<br\s*\/?>|\n{2,}/i)
    .map(wordsOf)
    .filter((words) => words.size >= 8);
}

/** How many of `mine` are almost the same (≥ 80% shared words) as one of `theirs`. */
export function similarParagraphCount(
  mine: readonly Set<string>[],
  theirs: readonly Set<string>[]
): number {
  return mine.filter((paragraph) => theirs.some((other) => overlap(paragraph, other) >= 0.8))
    .length;
}
