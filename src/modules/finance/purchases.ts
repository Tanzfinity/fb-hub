/** Big purchases (CAPEX): the sums that the screens show. Pure. Amounts are pence without VAT. */

export const PURCHASE_KINDS = ["safety", "upkeep", "saving", "growth"] as const;
export type PurchaseKind = (typeof PURCHASE_KINDS)[number];
/** Safety and upkeep are not judged by what they bring in. */
export const needsPayback = (kind: PurchaseKind) => kind === "saving" || kind === "growth";

export type Stage =
  "draft" | "asked" | "approved" | "refused" | "ordered" | "in_use" | "closed" | "cancelled";

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** Years to pay back and the yearly return. null: nobody has said what it brings in. */
export function payback(cost: number, yearly: number | null, lowerBy = 0) {
  const benefit = yearly === null ? 0 : (yearly * (100 - lowerBy)) / 100;
  if (benefit <= 0 || cost <= 0) return null;
  return { years: oneDecimal(cost / benefit), returnPct: oneDecimal((benefit / cost) * 100) };
}

export const monthlyDepreciation = (cost: number, lifeMonths: number | null) =>
  lifeMonths ? Math.round(cost / lifeMonths) : null;

/** The questions that help a person choose. half: heating, lifts and electrics, more than half of the cost of a new one. */
export const REPAIR_QUESTIONS = ["lasting", "whole", "better", "back", "half"] as const;
export type RepairAnswers = Record<(typeof REPAIR_QUESTIONS)[number], boolean>;

/**
 * A suggestion only: the person chooses and says why, and the accountant decides the tax treatment. split: part of the work
 * improves and part puts back what was there. null: the answers point nowhere.
 */
export function capexOrRepair(a: RepairAnswers): "capex" | "repair" | "split" | "running" | null {
  if (!a.lasting) return "running";
  if (a.whole || a.half) return "capex";
  if (a.better) return a.back ? "split" : "capex";
  return a.back ? "repair" : null;
}

export type PurchaseRow = {
  id: string;
  stage: string;
  cost_pence: number;
  budget_pence: number | null;
  more_pence: number | null;
  billed_pence: number;
  expected_pence: number;
  /** null: payments are not recorded. */
  paid_pence: number | null;
  /** Planned in an earlier year and not finished. */
  earlier: boolean;
};

/** Approved, or cancelled with money already spent: it is in the year's money. */
export const isAgreed = (stage: string) =>
  ["approved", "ordered", "in_use", "closed", "cancelled"].includes(stage);

/** In the sums and the list of its year. Cancelled before anything was billed: it no longer uses the budget. */
export const isGoing = (r: Pick<PurchaseRow, "stage" | "billed_pence">) =>
  isAgreed(r.stage) && !(r.stage === "cancelled" && !r.billed_pence);

const sum = (list: number[]) => list.reduce((n, x) => n + x, 0);

export function yearOfPurchases(all: PurchaseRow[], budget: number | null) {
  const rows = all.filter((r) => !r.earlier);
  const agreed = rows.filter(isGoing);
  // Whatever year it was planned for, it is decided now.
  const asked = all.filter((r) => r.stage === "asked");
  const more = all.filter((r) => r.more_pence !== null);
  const expected = sum(agreed.map((r) => r.expected_pence));
  return {
    budget,
    agreed: expected,
    agreedCount: agreed.filter((r) => r.stage !== "cancelled").length,
    paid: agreed.some((r) => r.paid_pence === null)
      ? null
      : sum(agreed.map((r) => r.paid_pence ?? 0)),
    /** Above the budget; below it when negative. */
    over: budget === null ? null : expected - budget,
    waiting: sum(asked.map((r) => r.cost_pence)) + sum(more.map((r) => r.more_pence ?? 0)),
    waitingCount: asked.length + more.length,
  };
}

/** Above its line in the budget, below when negative; null: it is not in the budget. */
export const besideBudget = (r: PurchaseRow) =>
  r.budget_pence === null ? null : r.expected_pence - r.budget_pence;

const agreedOf = (all: PurchaseRow[]) => all.filter((r) => !r.earlier && isGoing(r));

/** The part of the year's budget that no agreed purchase belongs to, so the rows add up to the total. */
export const restOfBudget = (rows: PurchaseRow[], budget: number | null) =>
  budget === null ? null : budget - sum(agreedOf(rows).map((r) => r.budget_pence ?? 0));

/** The agreed purchase that costs most more than the budget gave it. */
export function mostOver<R extends PurchaseRow>(rows: R[]): R | null {
  const over = (r: R) => r.expected_pence - (r.budget_pence ?? 0);
  const [first] = (agreedOf(rows) as R[])
    .filter((r) => over(r) > 0)
    .sort((a, b) => over(b) - over(a));
  return first ?? null;
}

/** What the person who decides needs to see: the year's budget, what is agreed, what else waits, and what is left after this one. */
export function ifApproved(rows: PurchaseRow[], budget: number | null, id: string, amount: number) {
  const year = yearOfPurchases(rows, budget);
  const others = yearOfPurchases(
    rows.filter((r) => r.id !== id),
    budget,
  );
  return {
    budget,
    agreed: year.agreed,
    others: others.waiting,
    left: budget === null ? null : budget - year.agreed - amount,
  };
}

const PATH = ["asked", "approved", "ordered", "in_use", "closed"] as const;
type Shown = { key: string; state: "done" | "now" | "next" };
export function stepsOf(stage: Stage): Shown[] {
  if (stage === "refused")
    return [
      { key: "asked", state: "done" },
      { key: "refused", state: "now" },
    ];
  if (stage === "cancelled") return [{ key: "cancelled", state: "now" }];
  const at = PATH.indexOf(stage as (typeof PATH)[number]);
  return PATH.map((key, i) => ({ key, state: i < at ? "done" : i === at ? "now" : "next" }));
}
