import { mayDo } from "./link-compare";
import type { ReadMonth, Waiting } from "./link-read";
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

export type AccountsNeed = {
  /** signIn: nothing new is read until somebody signs in again. stuck: nothing can be used as it is split. */
  kind: "signIn" | "figures" | "unmatched" | "stuck";
  link: string;
  company: string;
  /** The newest; null when it is about all of them. */
  month: string | null;
  /** How many more months. */
  more: number;
};
/**
 * A connection that stopped working, new figures that a person has to look at, and accounts in use without a line. Only months that have ended: the one that runs
 * is different every day. Without pay access there are no months, so nothing is said of figures.
 */
export function accountsNeeds(w: Waiting | null, now: string): AccountsNeed[] {
  return (w?.links ?? []).flatMap((l): AccountsNeed[] => {
    const whole = (kind: AccountsNeed["kind"]): AccountsNeed[] => [
      { kind, link: l.link, company: l.company_name, month: null, more: 0 },
    ];
    const lost = l.status === "sign_in_again" && l.off === null ? whole("signIn") : [];
    if (l.months && (l.blocked !== null || l.problem === "split_gone"))
      return [...lost, ...whole("stuck")];
    const ended = (l.months ?? []).filter((m) => m.month < now);
    const need = (kind: AccountsNeed["kind"], list: ReadMonth[]): AccountsNeed[] => {
      const months = list.map((m) => m.month).sort();
      return months.length
        ? [
            {
              kind,
              link: l.link,
              company: l.company_name,
              month: months.at(-1)!,
              more: months.length - 1,
            },
          ]
        : [];
    };
    return [
      ...lost,
      ...need(
        "figures",
        ended.filter((m) => mayDo(l, m) === "use"),
      ),
      ...need(
        "unmatched",
        ended.filter((m) => mayDo(l, m) === "match" && m.parts.some((p) => p.not_matched > 0)),
      ),
    ];
  });
}

/** The places whose accounts from Xero count in this month and are different there now: look at them before the month is closed. */
export const changedSinceUsed = (w: Waiting | null, month: string): (string | null)[] =>
  (w?.links ?? []).flatMap((l) =>
    (l.months ?? [])
      .filter((m) => m.month === month)
      .flatMap((m) => m.parts)
      .filter((p) => p.now_source === "link" && (p.state === "replaces" || p.state === "ends"))
      .map((p) => p.location),
  );
