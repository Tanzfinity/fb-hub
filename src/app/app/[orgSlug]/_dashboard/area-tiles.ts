import type { NavModel } from "@/components/app-shell/nav-model";

/** The phone hero's quick tiles, in board order. */
export const AREA_KEYS = ["rooms", "fnb", "people", "safety"] as const;
export type AreaKey = (typeof AREA_KEYS)[number];

/**
 * The phone hero's four area tiles (Rooms, F&B, People, Safety), from the same menu model the
 * sidebar uses: each opens its area's home (its dashboard, or its one page; owner, 11/12/2026),
 * and an area the menu leaves out has no tile. Pure.
 */
export function areaTiles(model: NavModel): { key: AreaKey; href: string }[] {
  const tiles: { key: AreaKey; href: string }[] = [];
  for (const key of AREA_KEYS) {
    // The Rooms tile covers Housekeeping and, where that is off, Maintenance (its old home).
    const home = (key === "rooms" ? ["rooms", "maintenance"] : [key])
      .map((k) => homeOf(model, k))
      .find(Boolean);
    if (home) tiles.push({ key, href: home });
  }
  return tiles;
}

function homeOf(model: NavModel, key: string): string | undefined {
  const entry = model.entries.find((e) => e.key === key);
  return entry && entry.kind !== "soon" ? entry.home.href : undefined;
}
