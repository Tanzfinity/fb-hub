/**
 * Anchors the reader marks "Changed in this version": those changed or added since the previous
 * version, from the comparison reg_record_version stores on the version (`changes.changed`,
 * `changes.added`). A first version has none. Pure.
 */
export function changedAnchors(changes: unknown): string[] {
  if (!changes || typeof changes !== "object") return [];
  const c = changes as { changed?: unknown; added?: unknown };
  const out: string[] = [];
  for (const list of [c.changed, c.added]) {
    if (!Array.isArray(list)) continue;
    for (const a of list) if (typeof a === "string" && !out.includes(a)) out.push(a);
  }
  return out;
}

/** Anchors the current version removed (`changes.removed`). A first version has none. Pure. */
export function removedAnchors(changes: unknown): string[] {
  if (!changes || typeof changes !== "object") return [];
  const list = (changes as { removed?: unknown }).removed;
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((a): a is string => typeof a === "string"))];
}
