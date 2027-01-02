import { addDays } from "@/core/time";

/** The next 13 weeks from what is expected on each day (fin_cash_flow). Whole pence. Pure. */

export const CASH_IN = [
  "sales_rooms",
  "sales_food_drink",
  "sales_spa",
  "sales_other",
  "events",
] as const;
export const CASH_OUT = [
  "wages",
  "hmrc",
  "suppliers",
  "overheads",
  "vat",
  "company_tax",
  "other",
] as const;
export const CASH_PARTS = [...CASH_IN, ...CASH_OUT, "purchases", "loans", "owner"] as const;
export type CashPart = (typeof CASH_PARTS)[number];

export type CashMove = {
  on_day: string;
  due_on: string;
  part: CashPart;
  what: string | null;
  /** In above £0, out below it. */
  pence: number;
  vat_pence: number | null;
  sure: "known" | "expected" | "budget";
  source_kind: string;
  source_id: string | null;
  item_key: string | null;
  /** unsure: money in that was due before the balance. It is taken to be in it. */
  state: "ahead" | "ask" | "kept" | "left" | "unsure";
  event_day: string | null;
};
/** Money in the bank that is not the business's own. */
export type Held = {
  deposits: { event_day: string; pence: number }[];
  vouchers: number;
  tips: number;
};
export type CashWeek = {
  /** The Monday. */
  start: string;
  end: string;
  open: number;
  in: number;
  out: number;
  close: number;
  /** Of what goes out: a bill, an order or a plan, or worked out. */
  known: number;
  estimated: number;
  /** Deposits of events still to come, vouchers and tips in the bank at the end of the week. */
  held: number;
  /** The day with the least of the business's own money, and the guests' money in the bank on it. */
  lowDay: { day: string; pence: number; held: number };
  /** That day is lower than where the week starts and where it ends. */
  dips: boolean;
  moves: CashMove[];
};

export const WEEKS = 13;
const mondayOf = (day: string) =>
  addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const sum = (moves: { pence: number }[]) => moves.reduce((n, m) => n + m.pence, 0);
const paid = (out: { pence: number }[]) => Math.abs(sum(out));

/** What is the business's own on that day. */
const spare = (d: { pence: number; held: number }) => d.pence - d.held;

export function cashWeeks(
  balance: number,
  today: string,
  moves: CashMove[],
  held: Held,
): CashWeek[] {
  const first = mondayOf(today);
  const live = moves.filter((m) => m.state !== "left" && m.state !== "unsure");
  // Deposits of events still to come after this day, vouchers and tips.
  const heldOn = (day: string) =>
    held.vouchers +
    held.tips +
    Math.max(
      0,
      sum(held.deposits.filter((d) => d.event_day > day)) +
        sum(
          live.filter(
            (m) => m.event_day && m.part === "events" && m.on_day <= day && m.event_day > day,
          ),
        ),
    );
  let open = balance + sum(live.filter((m) => m.on_day < first));
  return Array.from({ length: WEEKS }, (_, i) => {
    const start = addDays(first, i * 7);
    const end = addDays(start, 6);
    const inside = live.filter((m) => m.on_day >= start && m.on_day <= end);
    const out = inside.filter((m) => m.pence < 0);
    const known = paid(out.filter((m) => m.sure === "known"));
    const at = (day: string) => ({
      day,
      pence: open + sum(inside.filter((m) => m.on_day <= day)),
      held: heldOn(day),
    });
    // A low day earlier this week is over: the first week counts from what is there today.
    const from = i ? start : today;
    const starts = { ...at(addDays(from, -1)), day: from };
    const days = [...new Set(inside.map((m) => m.on_day))]
      .filter((day) => day >= from)
      .sort()
      .map(at);
    // The start of a later week is the end of the one before it, and counts there.
    const lowDay = (i && days.length ? days : [starts, ...days]).reduce((a, b) =>
      spare(b) < spare(a) ? b : a,
    );
    const week: CashWeek = {
      start,
      end,
      open,
      in: sum(inside.filter((m) => m.pence > 0)),
      out: paid(out),
      close: open + sum(inside),
      known,
      estimated: paid(out) - known,
      held: heldOn(end),
      lowDay,
      dips: spare(lowDay) < Math.min(open - heldOn(addDays(start, -1)), spare(at(end))),
      moves: inside,
    };
    open = week.close;
    return week;
  });
}

const own = (w: CashWeek) => spare(w.lowDay);

/** The week with the day that has the least of the business's own money, and the part that takes the most on that day. */
export function lowestWeek(weeks: CashWeek[]): CashWeek & { biggest: CashPart | null } {
  const low = weeks.reduce((a, b) => (own(b) < own(a) ? b : a));
  const parts = [...partsOf(low.moves.filter((m) => m.on_day === low.lowDay.day))]
    .filter(([, p]) => p < 0)
    .sort((a, b) => a[1] - b[1]);
  return { ...low, biggest: parts[0]?.[0] ?? null };
}

/** What can still be spent with the minimum kept on every day; null without a minimum. */
export function canSpend(weeks: CashWeek[], minimum: number | null): number | null {
  return minimum === null ? null : own(lowestWeek(weeks)) - minimum;
}

export function partsOf(moves: CashMove[]): Map<CashPart, number> {
  const parts = new Map<CashPart, number>();
  for (const m of moves) parts.set(m.part, (parts.get(m.part) ?? 0) + m.pence);
  return parts;
}

export function cashTotals(weeks: CashWeek[]) {
  const parts = partsOf(weeks.flatMap((w) => w.moves));
  const of = (key: CashPart) => parts.get(key) ?? 0;
  const running = [...CASH_IN, ...CASH_OUT].reduce((n, k) => n + of(k), 0);
  const free = running + of("purchases");
  return {
    running,
    purchases: of("purchases"),
    free,
    loans: of("loans"),
    owner: of("owner"),
    change: free + of("loans") + of("owner"),
  };
}

export type Change =
  | { kind: "sales"; bp: number }
  | { kind: "events" }
  | { kind: "costs"; bp: number }
  | { kind: "buy"; day: string; pence: number }
  | { kind: "without"; id: string };

/** The same forecast with one thing different. Nothing is saved. */
export function whatIf(
  moves: CashMove[],
  change: Change,
  { today, vatEvery }: { today: string; vatEvery: number },
): CashMove[] {
  const ahead = (m: CashMove) => m.on_day >= today;
  switch (change.kind) {
    case "sales": {
      const less = (pence: number) => Math.round((pence * change.bp) / 10_000);
      const sales = moves.filter((m) => m.source_kind === "sales" && ahead(m));
      return moves.map((m) => {
        if (sales.includes(m)) return { ...m, pence: m.pence - less(m.pence) };
        if (m.source_kind !== "vat" || !m.what) return m;
        // `what` is the last month of the return.
        const last = new Date(`${m.what}T00:00:00Z`);
        const at = (months: number) =>
          new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + months, 1))
            .toISOString()
            .slice(0, 10);
        const [from, to] = [at(1 - vatEvery), at(1)];
        const vat = sales
          .filter((x) => x.on_day >= from && x.on_day < to)
          .reduce((n, x) => n + (x.vat_pence ?? 0), 0);
        return { ...m, pence: Math.min(0, m.pence + less(vat)) };
      });
    }
    case "events":
      return moves.map((m) =>
        m.part === "events" && m.pence > 0 && m.source_kind !== "event_payment"
          ? { ...m, on_day: addDays(m.on_day, 14) }
          : m,
      );
    case "costs":
      return moves.map((m) =>
        m.sure !== "known" &&
        m.pence < 0 &&
        ["suppliers", "overheads", "wages", "hmrc"].includes(m.part)
          ? { ...m, pence: Math.round((m.pence * (10_000 + change.bp)) / 10_000) }
          : m,
      );
    case "buy": {
      const day = change.day < today ? today : change.day;
      return [
        ...moves,
        {
          on_day: day,
          due_on: day,
          part: "purchases",
          what: null,
          pence: -change.pence,
          vat_pence: 0,
          sure: "expected",
          source_kind: "purchase",
          source_id: null,
          item_key: null,
          state: "ahead",
          event_day: null,
        },
      ];
    }
    case "without":
      return moves.filter((m) => !(m.source_kind === "purchase" && m.source_id === change.id));
  }
}

export type CashGap = { gap: string; detail: string | null; n: number };
/** Without these the forecast leaves out money that goes out, comes in or is held for others, so nobody is told what they can still spend. */
const NEEDED = [
  "events_off",
  "spa_off",
  "sales",
  "wages",
  "vat",
  "vat_other",
  "budget",
  "whole_budget",
  "no_company",
  "link_accounts",
  "link_not_read",
  "link_back",
] as const;
export type NeededGap = (typeof NEEDED)[number];
export const missingForAnswer = (gaps: CashGap[]): NeededGap[] =>
  NEEDED.filter((k) => gaps.some((g) => g.gap === k));

/** The first week with a day below the minimum, without the guests' money; null when none does. */
export const firstBelow = (weeks: CashWeek[], minimum: number): CashWeek | null =>
  weeks.find((w) => own(w) < minimum) ?? null;
