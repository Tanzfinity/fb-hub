import type { MenuKey } from "@/components/app-shell/menu-map";
import type { NavGroupKey } from "@/components/app-shell/nav-model";
import type { WorkItem } from "@/core/my-work";
import { navAreaOf } from "../areas/_areas/plan";

/** The header menu that holds an area's pages (the areas are finer than the menus). */
const MENU_OF: Partial<Record<NavGroupKey, MenuKey>> = {
  briefing: "operations",
  operations: "operations",
  maintenance: "operations",
  fnb: "fnb",
  events: "events",
  rooms: "rooms",
  spa: "spa",
  people: "people",
  finance: "people",
  safety: "safety",
  intelligence: "reports",
};

/** The menu an item's page is in. Event items sit with Food & Beverage in the area lists. */
const menuOf = (kind: string): MenuKey | undefined =>
  kind.startsWith("event_") ? "events" : MENU_OF[navAreaOf(kind)];

export type AreaJobs = { menu: MenuKey | "other"; count: number };

/**
 * Open work per menu, in menu order, zeros included so an area can say "All clear". Work in a menu
 * the person does not have still counts, under "other", so the numbers add up to the My work
 * total. Finance and Reports hold no work of their own and show only when they do. Pure.
 */
export function jobsByArea(
  items: readonly Pick<WorkItem, "kind" | "snoozed_until">[],
  menus: readonly MenuKey[],
  now: number,
): AreaJobs[] {
  const counts = new Map<AreaJobs["menu"], number>(menus.map((m) => [m, 0]));
  let other = 0;
  for (const i of items) {
    if (i.snoozed_until && Date.parse(i.snoozed_until) > now) continue;
    const menu = menuOf(i.kind);
    if (menu && counts.has(menu)) counts.set(menu, counts.get(menu)! + 1);
    else other += 1;
  }
  for (const menu of ["finance", "reports"] as const) if (!counts.get(menu)) counts.delete(menu);
  const out: AreaJobs[] = [...counts].map(([menu, count]) => ({ menu, count }));
  return other ? [...out, { menu: "other", count: other }] : out;
}
