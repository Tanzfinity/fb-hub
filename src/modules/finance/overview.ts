import { ANYWHERE, buildView, findRow, type Cell, type PlView } from "./profit-loss";
import { HIDDEN_REASONS, type FinRow } from "./statement";

/** The overview of a month: the groups of the profit and loss beside the budget, and how each property does. Pure. */
export const OVERVIEW_ROWS = [
  "sales",
  "stock",
  "wages",
  "direct",
  "shared",
  "property",
  "ebitda",
] as const;
export type OverviewKey = (typeof OVERVIEW_ROWS)[number];

export type Against = {
  /** The amount less the budget; null when one of them is not known, hidden or not whole, or when a budgeted cost in it is not entered. */
  pence: number | null;
  verdict: "better" | "worse" | "same" | null;
};
export type OverviewRow = {
  key: OverviewKey;
  now: Cell;
  plan: Cell | null;
  against: Against | null;
};

/** A group of the statement as its profits count it, so the rows add up to EBITDA. */
export function groupOf(view: PlView, key: OverviewKey): Cell {
  if (key === "sales" || key === "ebitda") return findRow(view, key)!.cell;
  const terms = ["grossProfit", "gop", "ebitda"].flatMap((k) => findRow(view, k)?.terms ?? []);
  return terms.find((x) => x.key === key)!.cell;
}

/** What the business pays for the property is nothing spent there. */
const counted = (c: Cell) => (c.word === "held_by_business" ? 0 : c.pence);

export function againstOf(key: OverviewKey, now: Cell, plan: Cell): Against {
  const [a, b] = [counted(now), counted(plan)];
  if (a === null || b === null || now.unentered.length) return { pence: null, verdict: null };
  const pence = a - b;
  const good = key === "sales" || key === "ebitda" ? pence : -pence;
  return { pence, verdict: pence === 0 ? "same" : good > 0 ? "better" : "worse" };
}

/**
 * Every group that the month or the budget has something of, hidden or missing too. `open`: the month is not over, so a budget for
 * the whole of it says nothing about better or worse yet.
 */
export function overviewRows(view: PlView, plan: PlView | null, open: boolean): OverviewRow[] {
  const has = (v: PlView, key: OverviewKey) =>
    v.sections.some((s) => s.key === key && s.rows.some((r) => r.kind === "line"));
  return OVERVIEW_ROWS.filter(
    (key) =>
      key === "sales" ||
      key === "ebitda" ||
      has(view, key) ||
      (plan && has(plan, key)) ||
      groupOf(view, key).pence !== 0,
  ).map((key) => {
    const now = groupOf(view, key);
    const beside = plan && groupOf(plan, key);
    return {
      key,
      now,
      plan: beside,
      against: beside && !open ? againstOf(key, now, beside) : null,
    };
  });
}

/**
 * What the business itself sold and paid, outside its properties: with it, the properties add up to the EBITDA of the business.
 * null when there is nothing. Hidden pay stays hidden, as everywhere; a month without a release says so for every place, whether
 * there is pay or not, so that alone is nothing.
 */
export function businessOwn(rows: FinRow[], seesPay: boolean): PlView | null {
  const own = rows.filter((r) => r.locationId === null && r.source !== ANYWHERE);
  if (own.every((r) => r.source === "not_released" || r.source === "reopened")) return null;
  const view = buildView(own, { place: null, seesPay, inUse: () => [] });
  const none = (["sales", "ebitda"] as const).every((k) => groupOf(view, k).pence === 0);
  return none ? null : view;
}

/** Messages: finance.overview.status. */
export type PlaceStatus =
  | "not_over"
  | "hidden"
  | "budget_hidden"
  | "incomplete"
  | "no_budget"
  | "wages_high"
  | "wages_share"
  | "below"
  | "on_budget";

/** One percentage point, in hundredths of a per cent: less is noise. */
const WAGES_OVER = 100;

/**
 * One word for a property. Hidden pay hides its EBITDA, and then nothing is said that depends on either. `budget_hidden`: its own
 * figures show, and only those of the budget don't.
 */
export function placeStatus(view: PlView, plan: PlView | null, open: boolean): PlaceStatus {
  const ebitda = groupOf(view, "ebitda");
  if (ebitda.word === "hidden") return "hidden";
  if (ebitda.pence === null) return "incomplete";
  if (open) return "not_over";
  if (ebitda.unentered.length) return "incomplete";
  const target = plan && groupOf(plan, "ebitda");
  if (!target || target.pence === null)
    return target?.word === "hidden" ? "budget_hidden" : "no_budget";
  const [wages, budget] = [groupOf(view, "wages"), groupOf(plan, "wages")];
  if (
    wages.pence !== null &&
    budget.pence !== null &&
    wages.marginBp !== null &&
    budget.marginBp !== null &&
    wages.marginBp >= budget.marginBp + WAGES_OVER
  )
    // The same wages of lower sales are a higher share, and nobody spent more than was planned.
    return wages.pence > budget.pence ? "wages_high" : "wages_share";
  return ebitda.pence < target.pence ? "below" : "on_budget";
}

/** Why something on the page is hidden, each reason once; messages: finance.hidden. */
export function hiddenReasons(views: (PlView | null | undefined)[]): string[] {
  const found = new Set(
    views.flatMap((v) => (v ? OVERVIEW_ROWS.flatMap((k) => groupOf(v, k).reasons) : [])),
  );
  return HIDDEN_REASONS.filter((r) => found.has(r));
}

/** Bills whose last day to pay comes soon, the first one first. Credit notes are not to be paid. */
export function dueSoon<
  B extends { due_date: string | null; voided_at: string | null; is_credit: boolean },
>(bills: B[], today: string, until: string): B[] {
  return bills
    .filter(
      (b) =>
        !b.voided_at && !b.is_credit && b.due_date && b.due_date >= today && b.due_date <= until,
    )
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!));
}
