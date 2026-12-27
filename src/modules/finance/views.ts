/**
 * The first screens of Finance: the same figures, in the order each manager needs. A choice of layout and never of access: what somebody
 * may see is decided by the database for each figure. Pure.
 *
 * month: one property. week: yesterday and the days ahead. business: several properties side by side. work: what the finance team
 * has to do.
 */
export const VIEWS = ["month", "week", "business", "work"] as const;
export type View = (typeof VIEWS)[number];

/** From permissions and property access, never from the name of a role. */
export type ViewAccess = {
  whole: boolean;
  /** How many properties this person covers. */
  properties: number;
  bills: boolean;
  budget: boolean;
  approveBudget: boolean;
  manage: boolean;
  /** What the week has: its answer (the cost of the rota), only something else, or nothing. */
  week: "answer" | "some" | null;
};

/** The screens that have something in them for this person. */
export const viewsFor = (a: ViewAccess): View[] =>
  VIEWS.filter((v) =>
    v === "business"
      ? a.properties > 1
      : v === "week"
        ? a.week !== null
        : v === "work"
          ? a.bills
          : true,
  );

/** `chosen`: what the business set for the person's role. */
export function firstView(a: ViewAccess, chosen: string | null | undefined): View {
  const open = viewsFor(a);
  const set = open.find((v) => v === chosen);
  if (set) return set;
  // Who enters the bills of the whole business and doesn't approve its budgets keeps the books.
  if (a.whole && a.bills && !a.approveBudget) return "work";
  if (a.properties > 1) return "business";
  // Somebody who follows the figures and neither enters bills nor plans runs the days.
  return a.bills || a.budget || a.approveBudget || a.manage || a.week !== "answer"
    ? "month"
    : "week";
}
