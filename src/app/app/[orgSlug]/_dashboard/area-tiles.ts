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
    const entry = model.entries.find((e) => e.key === key);
    const first = !entry ? undefined : entry.kind === "link" ? entry.item : entry.items[0];
    if (first) tiles.push({ key, href: first.href });
  }
  return tiles;
}
