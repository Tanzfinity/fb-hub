import { againstOf, groupOf, type OverviewKey } from "./overview";
import type { PlView } from "./profit-loss";

/** What a manager should look at: profit and every cost that is worse than its budget, the largest amount first. Pure. */

export type NeedsPlace = {
  id: string | null;
  /** The month, or what it is expected to end at. */
  now: PlView;
  plan: PlView | null;
};
export type Need = {
  placeId: string | null;
  key: Exclude<OverviewKey, "sales">;
  /** How much worse than the budget. */
  pence: number;
};
const KEYS = ["ebitda", "wages", "stock", "direct", "shared", "property"] as const;
const MOST = 5;

/**
 * At most five, and how many more there are. EBITDA already holds the costs under it, so these amounts are never added up. `from`: smaller
 * differences are not worth a line; the business chooses it. A figure that is hidden, missing or not whole says nothing.
 */
export function needsYou(places: NeedsPlace[], from: number): { list: Need[]; more: number } {
  const all = places
    .flatMap(({ id, now, plan }) =>
      !plan
        ? []
        : KEYS.flatMap((key) => {
            const { pence, verdict } = againstOf(key, groupOf(now, key), groupOf(plan, key));
            return verdict === "worse" && Math.abs(pence!) >= from
              ? [{ placeId: id, key, pence: Math.abs(pence!) }]
              : [];
          }),
    )
    .sort((a, b) => b.pence - a.pence);
  return { list: all.slice(0, MOST), more: Math.max(0, all.length - MOST) };
}
