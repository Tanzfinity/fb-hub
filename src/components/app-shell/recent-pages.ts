/**
 * The last pages a person opened, shown in the jump box before they type (Phase A1, owner
 * 17/12/2026). Kept in this browser only, per business, as page addresses: nothing is sent or
 * stored on the server. Every read and write is guarded, so blocked or missing storage just
 * means no list.
 */
export const MAX_RECENT = 5;

const keyFor = (orgSlug: string) => `taventra.recent.${orgSlug}`;

/** The list with `href` first, once, cut to the last five. Pure. */
export function addRecent(list: readonly string[], href: string): string[] {
  return [href, ...list.filter((h) => h !== href)].slice(0, MAX_RECENT);
}

/** The person's recent pages that they still have, newest first. Pure. */
export function recentItems<T extends { href: string }>(items: T[], hrefs: readonly string[]): T[] {
  const byHref = new Map(items.map((i) => [i.href, i]));
  return hrefs.flatMap((h) => byHref.get(h) ?? []);
}

/** The saved addresses for a business, newest first; empty when none or unreadable. */
export function recentHrefs(orgSlug: string): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(keyFor(orgSlug));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((h): h is string => typeof h === "string").slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

/** Notes that the person opened `href`. Never throws. */
export function rememberPage(orgSlug: string, href: string): void {
  // Private pages leave nothing behind on a shared computer.
  if (
    /\/(me\/(speak-up|well-being|ask-hr|survey|interviews|starter)|staff\/(cases|hiring|surveys\/questions|hr-plan\/changes)|issues\/accidents)(\/|$)/.test(
      href,
    )
  )
    return;
  try {
    globalThis.localStorage?.setItem(
      keyFor(orgSlug),
      JSON.stringify(addRecent(recentHrefs(orgSlug), href)),
    );
  } catch {
    // Storage blocked or full: the list is a convenience.
  }
}
