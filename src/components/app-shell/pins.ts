import type { NavItem } from "./nav-link";

/**
 * The pinned pages beside the logo (Phase A1, owner 17/12/2026): each person chooses up to six,
 * saved as keys in their own preference (member_preferences, surface `shortcuts`, `order`). Pure,
 * so the shell, the editor and tests share it. A pin can only point at a page the person can
 * already open: keys for anything else are dropped.
 */
export const MAX_PINS = 6;

/** Overview, My work and Rota (My work replaced Approvals in Phase A4, 17/12/2026). */
export const DEFAULT_PIN_KEYS: readonly string[] = ["overview", "inbox", "rota"];

/** The preference surface the pins are saved under. */
export const PINS_SURFACE = "shortcuts";

/** A page's pin key: "overview" for the workspace home, else its path under the workspace. */
export function pinKey(item: Pick<NavItem, "href">, base: string): string {
  if (item.href === base) return "overview";
  return item.href.startsWith(`${base}/`) ? item.href.slice(base.length + 1) : item.href;
}

/** The person's pins: saved keys in their order (defaults when nothing is saved), at most six. */
export function pinsFor(
  pages: NavItem[],
  base: string,
  saved: readonly string[] | null,
): NavItem[] {
  const byKey = new Map<string, NavItem>();
  for (const p of pages) {
    const key = pinKey(p, base);
    if (!byKey.has(key)) byKey.set(key, p);
  }
  const out: NavItem[] = [];
  const seen = new Set<string>();
  for (const key of saved ?? DEFAULT_PIN_KEYS) {
    const item = byKey.get(key);
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length === MAX_PINS) break;
  }
  return out;
}
