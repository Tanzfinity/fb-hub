import { pounds } from "./dash-words";
import type { Say } from "./pl-words";
import { lifeInWords } from "./assets";
import { besideBudget, type PurchaseRow } from "./purchases";

/** Words of the CAPEX screens that more than one of them uses. Pure. */

/** "10 years", "2 years and 6 months". */
export function lifeWords(t: Say, months: number): string {
  const life = lifeInWords(months);
  return t("capex.worth.life", {
    ...life,
    both: life.years > 0 && life.months > 0 ? "yes" : "no",
  });
}

export type Beside = { words: string; tone?: "good" | "bad" | "quiet" };
/** Beside its line in the budget: "£350 under", "£500 over", "On budget". Something that was not in it says so. */
export function besideWords(t: Say, r: PurchaseRow): Beside {
  const by = besideBudget(r);
  return by === null
    ? { words: t("capex.list.extra", { amount: pounds(r.expected_pence) }), tone: "bad" }
    : overUnder(t, by);
}
export function overUnder(t: Say, by: number): Beside {
  if (Math.abs(by) < 50) return { words: t("capex.list.same"), tone: "quiet" };
  return by > 0
    ? { words: t("capex.list.over", { amount: pounds(by) }), tone: "bad" }
    : { words: t("capex.list.under", { amount: pounds(-by) }), tone: "good" };
}
