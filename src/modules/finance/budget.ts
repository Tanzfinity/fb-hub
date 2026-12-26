import type { Area, FinRow, LineKey, RowStatus } from "./statement";
import { lineSection } from "./statement";
import { addMonths } from "./months";

/**
 * Yearly budgets as public.fin_budget() returns them (migration 20270110100090), and the arithmetic the forms show while
 * somebody types. The database works every amount out again (private.fin_budget_work_out) and only its amounts count; both
 * are tested against the same hand-worked numbers. Pure.
 */

export const RISES = ["pay_rise", "price_rise", "energy_rise"] as const;
export type Rise = (typeof RISES)[number];
/** What drives the sales of a part; messages: finance.budgets.drivers. */
export const SALES_DRIVERS = {
  sales_rooms: ["rooms_available", "rooms_sold_bp", "room_rate"],
  sales_food_drink: ["covers", "spend_per_head"],
  sales_events: ["events", "value_per_event"],
  sales_spa: ["treatments", "value_per_treatment"],
} as const satisfies Partial<Record<LineKey, readonly string[]>>;
export type DrivenLine = keyof typeof SALES_DRIVERS;
export type SalesDriver = (typeof SALES_DRIVERS)[DrivenLine][number];
export const isDriven = (line: string): line is DrivenLine => line in SALES_DRIVERS;
/** How a driver is typed: a whole number, pounds or a per cent. */
export const driverKind = (d: SalesDriver): "count" | "pounds" | "percent" =>
  d === "rooms_sold_bp"
    ? "percent"
    : d === "room_rate" || d.startsWith("value_") || d === "spend_per_head"
      ? "pounds"
      : "count";

export const BUDGET_PARTS = [
  "rooms",
  "food_drink",
  "events",
  "spa",
  "other",
] as const satisfies Area[];
export const STARTS = [
  "year_before",
  "two_years_before",
  "budget",
  "properties",
  "file",
  "empty",
] as const;
export type Start = (typeof STARTS)[number];
export type BudgetStatus = "draft" | "sent" | "approved" | "replaced";

export type BudgetHead = {
  id: string;
  location_id: string | null;
  year_start: string;
  name: string;
  version: number;
  status: BudgetStatus;
  created_at: string;
  author: string | null;
  /** False: only the parts that this person was asked for. */
  whole: boolean;
  my_parts: Area[];
  started_from?: Start;
  reason?: string | null;
  returned_reason?: string | null;
  sent_at?: string | null;
  sent_by?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  approved_alone?: boolean;
  approved_changed?: boolean;
  approved_unseen?: boolean;
  parts?: number;
  ready?: number;
};
/** "business": what the business pays itself, beside the lines of its properties. Only in a budget of the whole business. */
export type BudgetArea = Area | "business";
export type BudgetLine = {
  area: BudgetArea | "all";
  line: LineKey;
  month: string;
  amount_pence: number | null;
  base_pence: number | null;
  status: "ok" | "missing" | "hidden";
  source: string;
  how: "typed" | "drivers" | "share";
  share_bp: number | null;
  revision: number | null;
  mine: boolean;
};
export type Purchase = {
  id: string;
  name: string;
  month: string;
  area: Area;
  amount_pence: number;
};
export type Budget = BudgetHead & {
  sees_pay: boolean;
  lines: BudgetLine[];
  drivers: { driver: SalesDriver | Rise; month: string; value: number }[];
  part_list: {
    area: Area;
    department: string;
    person: string | null;
    person_id: string | null;
    ready_at: string | null;
    /** Moves with every line of the part that is saved or taken out, and with the rises. */
    revision: number;
  }[];
  purchases?: Purchase[];
  assumed_at?: number;
  /** What starting it did: the months from an earlier year, the rises already in, what was not copied or is still to fill in. */
  notes?: {
    older?: { month: string; from: string }[];
    rises?: { rise: Rise; from: string }[];
    /** Rises after this year: a copy for a later year has them. */
    later?: { rise: Rise; from: string }[];
    left_out?: string[];
    to_fill?: string[];
  };
  /** The approved budget of each month, when another one covers some of the same. */
  used?: { month: string; id: string; name: string; version: number }[] | null;
  /** Goes with every move, so an old page never moves other figures. */
  revision?: number;
  wage_people?: number | null;
  can_edit?: boolean;
  can_take_back?: boolean;
  can_return?: boolean;
  approve?: "no" | "yes" | "alone" | "someone_else";
  approver_changed?: boolean;
  replaces?: boolean;
  people?: {
    area: Area;
    department_id: string;
    department: string;
    user_id: string;
    person: string;
  }[];
};

export const yearMonths = (start: string) =>
  Array.from({ length: 12 }, (_, i) => addMonths(start, i));
/** "2027", or "2027/28" when the year does not start in January. */
export const yearName = (start: string) => {
  const y = Number(start.slice(0, 4));
  return start.slice(5, 7) === "01" ? `${y}` : `${y}/${String((y + 1) % 100).padStart(2, "0")}`;
};
export const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** One budget in a list to choose from. What tells two apart comes first: a phone cuts off the end. */
export const choiceOf = (
  b: Pick<BudgetHead, "name" | "version" | "year_start">,
  place: string,
  status: string,
) => `${yearName(b.year_start)} v${b.version}, ${place}, ${status}: ${b.name}`;

/** Why wages are hidden, each reason once; messages: finance.hidden. */
export const whyHidden = (lines: Pick<BudgetLine, "status" | "source">[]) => [
  ...new Set(lines.filter((l) => l.status === "hidden").map((l) => l.source)),
];

/** a ÷ b to the nearest whole, half away from zero, exact for any size. */
function divide(a: bigint, b: bigint): number {
  const size = a < BigInt(0) ? -a : a;
  const whole = (size * BigInt(2) + b) / (b * BigInt(2));
  return Number(a < BigInt(0) ? -whole : whole) || 0;
}

export type Drivers = Partial<Record<SalesDriver, number | null>>;
/**
 * The sales of one month in pence, rounded once: rooms a night × nights × share sold × rate; covers × spend; events or
 * treatments × value. null while one of them is not filled in: that is not £0.
 */
export function salesFromDrivers(line: DrivenLine, d: Drivers, month: string): number | null {
  const values = SALES_DRIVERS[line].map((k) => d[k]);
  if (values.some((v) => v === null || v === undefined)) return null;
  const product = values.reduce<bigint>((n, v) => n * BigInt(v!), BigInt(1));
  return line === "sales_rooms"
    ? divide(product * BigInt(daysIn(month)), BigInt(10_000))
    : Number(product);
}

/** `bp`: hundredths of a per cent. */
export const shareOfSales = (sales: number | null, bp: number) =>
  sales === null ? null : divide(BigInt(sales) * BigInt(bp), BigInt(10_000));

/** Twelve months with a rise from one of them on (0 to 11), each rounded for itself. */
export const applyRise = (monthly: (number | null)[], bp: number, fromMonth: number) =>
  monthly.map((p, i) =>
    p === null || i < fromMonth ? p : divide(BigInt(p) * BigInt(10_000 + bp), BigInt(10_000)),
  );

/** A yearly amount as twelve months that add up to it exactly. */
export const spreadYear = (pence: number) =>
  Array.from(
    { length: 12 },
    (_, i) =>
      divide(BigInt(pence) * BigInt(i + 1), BigInt(12)) -
        divide(BigInt(pence) * BigInt(i), BigInt(12)) || 0,
  );

/** null when one of them is not known. */
export const sumOf = (list: (number | null)[]) =>
  list.reduce<number | null>((n, p) => (n === null || p === null ? null : n + p), 0);

/** The rows of a budget as those of a month, for the same view as the profit and loss. */
export const budgetRows = (
  lines: Pick<BudgetLine, "area" | "line" | "month" | "amount_pence" | "status" | "source">[],
  place: string | null,
): FinRow[] =>
  lines.map((l) => ({
    locationId: place,
    month: l.month,
    area: l.area === "business" ? "shared" : l.area,
    line: l.line,
    amountPence: l.amount_pence,
    status: l.status as RowStatus,
    source: l.source,
  }));

/** One line of a budget: what a person changes in one go. */
export type LineYear = {
  area: BudgetArea;
  line: LineKey;
  how: BudgetLine["how"];
  shareBp: number | null;
  seen: number;
  months: {
    month: string;
    amount: number | null;
    base: number | null;
    status: BudgetLine["status"];
  }[];
  year: number | null;
  /** Some of it is hidden from this person. */
  hidden: boolean;
  gaps: string[];
};
export function linesOf(b: Pick<Budget, "lines">): LineYear[] {
  const by = new Map<string, BudgetLine[]>();
  for (const l of b.lines)
    if (l.area !== "all") by.set(lineId(l), [...(by.get(lineId(l)) ?? []), l]);
  return [...by.values()].map((list) => {
    const months = list
      .map((l) => ({
        month: l.month,
        amount: l.amount_pence,
        base: l.base_pence,
        status: l.status,
      }))
      .sort((a, z) => a.month.localeCompare(z.month));
    return {
      area: list[0].area as BudgetArea,
      line: list[0].line,
      how: list[0].how,
      shareBp: list[0].share_bp,
      seen: Math.max(...list.map((l) => l.revision ?? 0)),
      months,
      year: sumOf(months.map((m) => m.amount)),
      hidden: list.some((l) => l.status === "hidden"),
      gaps: months.filter((m) => m.status === "missing").map((m) => m.month),
    };
  });
}
export const lineId = (l: { area: string; line: string }) => `${l.area}:${l.line}`;

/** Lines that a budget can still get: sales in their own part, department costs in each part, the rest shared. */
export function linesToAdd(
  have: { area: string; line: string }[],
  lines: { key: string; section: string; by_area: boolean }[],
  o: {
    areas: readonly Area[];
    whole: boolean;
    /** The costs that the business was asked for beside its properties. */
    own?: string[];
  },
): { area: BudgetArea; line: LineKey }[] {
  const taken = new Set(have.map(lineId));
  return lines
    .filter(
      (l) => l.section !== "memo" && l.section !== "unmatched" && (o.whole || l.key !== "tax"),
    )
    .flatMap((l) => {
      const at: Area[] =
        l.section === "sales" ? [l.key.slice(6) as Area] : l.by_area ? [...o.areas] : ["shared"];
      return at
        .filter((area) => o.areas.includes(area))
        .map<{ area: BudgetArea; line: LineKey }>((area) => ({ area, line: l.key as LineKey }))
        .concat(o.own?.includes(l.key) ? [{ area: "business", line: l.key as LineKey }] : []);
    })
    .filter((l) => !taken.has(lineId(l)));
}

export const canShare = (line: LineKey) =>
  ["stock", "direct", "shared"].includes(lineSection(line));
/** Which rise is added to what is typed on a line. */
export const riseOf = (line: LineKey): Rise | null =>
  line === "wages" || line === "employer_costs"
    ? "pay_rise"
    : line === "energy"
      ? "energy_rise"
      : canShare(line)
        ? "price_rise"
        : null;
