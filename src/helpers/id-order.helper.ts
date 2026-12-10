/**
 * Documents fetched with `{ _id: { $in: ids } }`, put back in the order of
 * `ids`: an editor's picks are an ordered list, and `$in` keeps no order
 * (ADR-084). Ids with no document (deleted, or filtered out as drafts) are
 * skipped.
 */
export function inIdOrder<T extends { _id: { toString: () => string } }>(
  docs: readonly T[],
  ids: readonly { toString: () => string }[]
): T[] {
  const byId = new Map(docs.map((doc) => [doc._id.toString(), doc]));

  return ids.map((id) => byId.get(id.toString())).filter((doc): doc is T => doc !== undefined);
}
