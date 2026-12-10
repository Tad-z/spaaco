/**
 * Finds what looks like a person's name in a pro bono highlight (ADR-122).
 *
 * Pro bono highlights never name the client. A full name detector is out of
 * reach, so this catches the way names are actually written in these
 * summaries: a title or honorific followed by a capitalised word ("Mrs Bello",
 * "Chief Adeyemi", "Alhaji Musa"). Descriptions such as "a widow" or "a
 * community cooperative" pass.
 */

const TITLES = [
  'Mr',
  'Mrs',
  'Ms',
  'Miss',
  'Mx',
  'Dr',
  'Prof',
  'Professor',
  'Chief',
  'Alhaji',
  'Alhaja',
  'Mallam',
  'Malam',
  'Hajia',
  'Engr',
  'Barr',
  'Barrister',
  'Pastor',
  'Rev',
  'Reverend',
  'Madam',
  'Mama',
  'Baba',
  'Sir',
  'Lady',
  'Hon',
  'Oba',
  'Otunba',
  'Mazi',
  'Pa',
  'Deacon',
  'Deaconess',
  'Bishop',
  'Imam',
];

const NAME_PATTERN = new RegExp(
  `\\b(?:${TITLES.join('|')})\\.?\\s+[A-Z][\\p{L}'’-]+(?:\\s+[A-Z][\\p{L}'’-]+)?`,
  'u'
);

/** The first thing that looks like a name, or null when there is none. */
export function findClientName(text: string | null | undefined): string | null {
  if (typeof text !== 'string') return null;
  const match = NAME_PATTERN.exec(text);
  return match === null ? null : match[0];
}
