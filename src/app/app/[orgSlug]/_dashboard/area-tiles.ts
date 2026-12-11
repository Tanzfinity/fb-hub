import type { NavModel } from "@/components/app-shell/nav-model";

/** The phone hero's quick tiles, in board order. */
export const AREA_KEYS = ["rooms", "fnb", "people", "safety"] as const;
export type AreaKey = (typeof AREA_KEYS)[number];

/**
 * The phone hero's four area tiles (Rooms, F&B, People, Safety), from the same menu model the
 * sidebar uses: each links to the first page of its group the person has, and a group the
 * menu leaves out has no tile. A one-page group (a direct link in the menu, e.g. Rooms →
 * Maintenance) counts. Pure.
 */
export function areaTiles(model: NavModel): { key: AreaKey; href: string }[] {
  const tiles: { key: AreaKey; href: string }[] = [];
  for (const key of AREA_KEYS) {
    // The Rooms tile covers Housekeeping and, where that is off, Maintenance (its old home).
    const first = (key === "rooms" ? ["rooms", "maintenance"] : [key])
      .map((k) => firstPage(model, k))
      .find(Boolean);
    if (first) tiles.push({ key, href: first.href });
  }
  return tiles;
}

function firstPage(model: NavModel, key: string) {
  const entry = model.entries.find((e) => e.key === key);
  if (!entry) return undefined;
  return entry.kind === "link" ? entry.item : entry.kind === "group" ? entry.items[0] : undefined;
}
