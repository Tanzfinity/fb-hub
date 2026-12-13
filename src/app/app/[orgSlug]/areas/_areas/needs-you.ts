import type { NavGroupKey } from "@/components/app-shell/nav-model";
import type { ActionItem } from "@/core/action-centre";
import { navAreaOf } from "./plan";

/**
 * The area's open Action Centre items, most urgent first (the order they arrive in): the same
 * rule as the Attention card's list, so the "Needs you" panel and the card agree. Snoozed items
 * are left out; with a property chosen, items at other properties are left out.
 */
export function areaNeedsYou(
  items: ActionItem[],
  area: NavGroupKey,
  locationId?: string,
): ActionItem[] {
  return items.filter(
    (i) =>
      navAreaOf(i.kind) === area &&
      !i.snoozed_until &&
      (!locationId || !i.location_id || i.location_id === locationId),
  );
}
