import type { PayType } from "./close";
import { addMonths, monthOf } from "./months";

/** One property's day: what public.fin_day() returns, and the sums that its screen shows. Whole pence; null is not known, never 0. */

export const STREAMS = ["food_drink", "rooms", "spa", "events", "other"] as const;
export type Stream = (typeof STREAMS)[number];
export const OTHER_KINDS = [
  "tips",
  "vouchers_sold",
  "deposits",
  "guest_accounts_paid",
  "other",
] as const;
export type OtherKind = (typeof OTHER_KINDS)[number];

export type DaySale = {
  stream: Stream;
  owner: "takings" | "typed" | "events" | "spa";
  source: string | null;
  /** Sent by a connected till, so it cannot be typed over. */
  from_system: boolean;
  /** The tills have to explain it. Not true of event sales, which are paid by invoice, nor of sales typed once a month. */
  at_till: boolean;
  net_pence: number | null;
  vat_pence: number | null;
  food_pence: number | null;
  drink_pence: number | null;
  /** null: nothing was entered, and nothing is usually sold on this day. */
  status: "ok" | "estimate" | "missing" | "choose_source" | "monthly" | "not_connected" | null;
};
export type DayOther = {
  id: string;
  kind: OtherKind;
  what: string | null;
  /** The payment in Events that it is. */
  payment_id: string | null;
  undone: boolean;
  pence: number;
};
export type DayTill = {
  id: string;
  name: string;
  counted: boolean;
  /** False: added after this day, so nothing waits for it. */
  used: boolean;
  counted_by: string | null;
  counted_at: string | null;
  counted_pence: number | null;
  float_pence: number | null;
  /** From the card machine; null without a slip. */
  card_pence: number | null;
  cash_reported: number | null;
  card_reported: number | null;
  /** pay: it became a bill for wages, so what the counter wrote is only for people who may see pay. */
  paid_out: {
    id: string;
    what: string | null;
    pence: number;
    bill_id: string | null;
    pay?: boolean;
  }[];
  /** Said on the day. */
  reason: string | null;
  /** Said by whoever counted. */
  said: string | null;
  /** Put away since: it is still asked for the days before. */
  put_away: boolean;
  /** Why a till that was put away was not used on this day. */
  not_used: string | null;
};
export type DayStop = { code: string; name?: string; stream?: Stream; kind?: PayType };
export type DayFigures = {
  /** Marked as a day on which the property was closed: no sales are none. */
  shut: boolean;
  sales: DaySale[];
  other: DayOther[];
  payments: { kind: PayType; pence: number | null }[];
  tills: DayTill[];
  /** Why the till reports do not add up to the day. */
  reason: string | null;
  reason_over_pence: number;
  /** What still has to be done before the day can be closed. */
  stops: DayStop[];
};
export type Unknown = "sales" | "payments" | "counts";
export type DayTotals = {
  net: number | null;
  vat: number | null;
  gross: number | null;
  toAccountFor: number | null;
  reported: number | null;
  /** Below zero: the till reports show less than the day should add up to. */
  reportDifference: number | null;
  cashReported: number | null;
  /** What was taken in cash: counted, less the float, with what was paid out of the till. */
  cashCounted: number | null;
  /** Below zero: short. */
  cashDifference: number | null;
  cardReported: number | null;
  cardCounted: number | null;
  cardDifference: number | null;
  paidOut: number;
  toBank: number | null;
  /** Which parts are not known yet, so that a total can say why it is empty. */
  unknown: Unknown[];
};

/** A sum that is only known when each part is; with no parts at all, nothing is known. */
const sum = (parts: (number | null)[]) =>
  parts.length === 0 || parts.includes(null) ? null : parts.reduce<number>((a, b) => a + b!, 0);
const less = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
const plus = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);

export const paidOutOf = (till: DayTill) => till.paid_out.reduce((a, p) => a + p.pence, 0);
export const cashDifferenceOf = (till: DayTill) =>
  less(plus(less(till.counted_pence, till.float_pence), paidOutOf(till)), till.cash_reported);
const takesCards = (till: DayTill) => till.card_pence !== null || till.card_reported !== null;
/** No card total is £0 only once the till is counted and its report is typed: before that a card total may still come. */
const cardPart = (till: DayTill, side: "card_pence" | "card_reported") =>
  !takesCards(till) && till.counted && till.cash_reported !== null ? 0 : till[side];
export const cardDifferenceOf = (till: DayTill) => less(till.card_pence, till.card_reported);

export function dayTotals(
  day: Pick<DayFigures, "shut" | "sales" | "other" | "payments" | "tills">,
): DayTotals {
  const sales = day.sales.filter(
    (s) => s.at_till && s.status !== null && s.status !== "not_connected",
  );
  const tills = day.tills.filter((t) => t.used);
  // Somebody said that the only till was not used: then there is no cash, and that is known.
  const unused = !tills.length && day.tills.some((t) => t.not_used);
  const ofTills = (parts: (number | null)[]) => (unused ? 0 : sum(parts));
  const none = day.shut && sales.length === 0;
  const net = none ? 0 : sum(sales.map((s) => s.net_pence));
  const vat = none ? 0 : sum(sales.map((s) => s.vat_pence));
  const gross = plus(net, vat);
  const toAccountFor = plus(
    gross,
    day.other.reduce((a, o) => a + o.pence, 0),
  );
  const cashReported = ofTills(tills.map((t) => t.cash_reported));
  const cardReported = ofTills(tills.map((t) => cardPart(t, "card_reported")));
  const reported = plus(
    plus(cashReported, cardReported),
    day.payments.length ? sum(day.payments.map((p) => p.pence)) : 0,
  );
  const toBank = ofTills(tills.map((t) => less(t.counted_pence, t.float_pence)));
  const paidOut = day.tills.reduce((a, t) => a + paidOutOf(t), 0);
  const cashCounted = plus(
    toBank,
    tills.reduce((a, t) => a + paidOutOf(t), 0),
  );
  const cardCounted = ofTills(tills.map((t) => cardPart(t, "card_pence")));
  const unknown: Unknown[] = [];
  if (toAccountFor === null) unknown.push("sales");
  if (reported === null) unknown.push("payments");
  if (cashCounted === null || cardCounted === null) unknown.push("counts");
  return {
    net,
    vat,
    gross,
    toAccountFor,
    reported,
    reportDifference: less(reported, toAccountFor),
    cashReported,
    cashCounted,
    cashDifference: less(cashCounted, cashReported),
    cardReported,
    cardCounted,
    cardDifference: less(cardCounted, cardReported),
    paidOut,
    toBank,
    unknown,
  };
}

/** Tills that were put away since, and that nobody counted on this day. */
export const leftOut = (day: Pick<DayFigures, "tills">) =>
  day.tills.filter((x) => x.put_away && !x.counted && !x.cash_reported && !x.card_reported);

export type DayStatus = "not_started" | "draft" | "handed_in" | "closed" | "reopened";
export type MyPart = "counted" | "handed_in" | null;
export type HandIn = { by: string | null; at: string };
type By = { by: string | null; at: string; reason: string | null };
/** What public.fin_day() returns. */
export type DayRecord = {
  day: string;
  /** The trading day that is running. */
  today: string;
  /** This property closes that day. */
  closes: boolean;
  status: DayStatus;
  /** Goes up with each change; a save made on an older one is refused. */
  revision: number;
  /** A mark of the figures shown, so that nobody signs what they did not see. */
  seen: string | null;
  month_locked: boolean;
  shut: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  signed_by: string | null;
  signed_at: string | null;
  one_person: boolean | null;
  sent_back: By | null;
  reopened: By | null;
  /** Who handed it in before the hand-in that is there now. They never sign it either. */
  hand_ins: HandIn[];
  /** Handed in, and everybody who may sign counted a till or handed it in. */
  nobody_signs: boolean | null;
  second_person: boolean;
  my_part: MyPart;
  pay_types: PayType[];
  figures: DayFigures;
  changed: { stream: Stream | "payment"; was: number | null; now: number | null }[];
  versions: {
    version: number;
    signed_by: string | null;
    signed_at: string;
    one_person: boolean;
    reopened_by: string | null;
    reopened_reason: string | null;
    hand_ins: HandIn[];
  }[];
  /** Event payments of that day that no day counts yet. */
  offers: { id: string; invoice: string; method: string; pence: number }[];
};

export type DayRow = {
  day: string;
  status: DayStatus | "shut";
  changed: boolean;
  submitted_by: string | null;
  signed_by: string | null;
  one_person: boolean | null;
  my_part: MyPart;
  net_pence: number | null;
  cash_difference: number | null;
  to_bank: number | null;
};
/** What public.fin_close_month() returns. */
export type MonthOfDays = {
  month: string;
  today: string;
  /** null: this property does not use daily close. */
  from_day: string | null;
  locked: boolean;
  days: DayRow[];
  not_banked_pence: number;
  bankings: {
    id: string;
    banked_on: string;
    pence: number;
    reference: string | null;
    recorded_by: string | null;
  }[];
};
/** What public.fin_close_left() returns: one for each property that uses daily close. */
export type CloseLeft = {
  id: string;
  name: string;
  /** Days of the month that nobody closed, up to yesterday. */
  open: string[];
  changed: string[];
  /** Days that somebody agreed to when the month was closed without them. */
  confirmed: number;
  not_banked_pence: number;
  to_sign: { day: string; mine: boolean }[];
};
/** What public.fin_unsigned_days() returns: one for each property with days of earlier months that nobody signed. */
export type UnsignedDays = {
  id: string;
  name: string;
  total: number;
  /** How many of them this person can sign; the others wait for somebody else. */
  mine: number;
  /** The oldest day that this person can sign, otherwise the oldest. */
  first: string;
  /** The five oldest. */
  days: { day: string; status: Exclude<DayStatus, "closed">; mine: boolean }[];
  months: { month: string; n: number }[];
};
/** The days that are not named, by month. */
export function restOfMonths({ days, months }: Pick<UnsignedDays, "days" | "months">) {
  const named = new Map<string, number>();
  for (const { day } of days) {
    const month = `${day.slice(0, 7)}-01`;
    named.set(month, (named.get(month) ?? 0) + 1);
  }
  return months
    .map((m) => ({ month: m.month, n: m.n - (named.get(m.month) ?? 0) }))
    .filter((m) => m.n > 0);
}

export type NextStep =
  | "fill"
  | "unfinished"
  | "hand_in"
  | "sign"
  | "other_signs"
  | "waits"
  | "reopen"
  | "changed"
  | "done"
  | "locked";

/** The one thing that comes next on a day, for this person. The database decides again. */
export function nextStep(
  day: {
    status: DayStatus;
    month_locked: boolean;
    second_person: boolean;
    my_part: MyPart;
    changed: unknown[];
    figures: { stops: unknown[] };
  },
  me: { enter: boolean; sign: boolean; reopen: boolean },
): NextStep {
  if (day.month_locked) return "locked";
  if (day.status === "closed")
    return day.changed.length ? (me.reopen ? "reopen" : "changed") : "done";
  if (day.figures.stops.length) return me.enter ? "fill" : "unfinished";
  if (!day.second_person && me.sign) return "sign";
  if (day.status === "handed_in") return !me.sign ? "waits" : day.my_part ? "other_signs" : "sign";
  return me.enter ? "hand_in" : "unfinished";
}

const REPORTS = ["cash_report", "card_report", "card_slip", "pay_type"];
const COUNTS = ["count", "no_count", "no_tills"];
const REASONS = ["reason", "report_reason"];
/** What still stops the day, under the question that it answers. */
export function checksOf(stops: DayStop[]) {
  const of = (codes: string[]) => stops.filter((s) => codes.includes(s.code));
  const known = [...REPORTS, ...COUNTS, ...REASONS];
  return {
    sales: stops.filter((s) => !known.includes(s.code)),
    reports: of(REPORTS),
    counts: of(COUNTS),
    reasons: of(REASONS),
  };
}

/** The month of days in a few figures. The day that is running is not late. */
export function summaryOf(
  days: DayRow[],
  today: string,
  me: { sign: boolean; secondPerson: boolean },
) {
  const due = days.filter((d) => d.status !== "shut" && (d.day < today || d.status === "closed"));
  const closed = due.filter((d) => d.status === "closed");
  const known = closed.filter((d) => d.cash_difference !== null);
  const toSign = days.filter((d) => d.status === "handed_in");
  const changed = closed.filter((d) => d.changed);
  const mine = me.sign ? toSign.find((d) => !me.secondPerson || !d.my_part) : undefined;
  const open = due.find((d) => d.status !== "closed" && d.status !== "handed_in") ?? changed[0];
  return {
    closed: closed.length,
    of: due.length,
    toSign: toSign.map((d) => d.day),
    changed: changed.map((d) => d.day),
    /** null: no day is closed yet. */
    cashDifference: known.length ? known.reduce((n, d) => n + d.cash_difference!, 0) : null,
    next: mine
      ? { day: mine.day, step: "sign" as const }
      : open
        ? { day: open.day, step: "open" as const }
        : null,
  };
}

/**
 * Days that wait for a signature, without those of the other ended months that "Earlier days not signed" lists above, for people who
 * may sign. That list holds the last six ended months (private.fin_unsigned_rows) and leaves out the month on the screen.
 */
export function signBelow<T extends { day: string }>(
  waiting: T[],
  { month, now, listed }: { month: string; now: string; listed: boolean },
) {
  const first = addMonths(now, -6);
  return listed
    ? waiting.filter((d) => {
        const m = monthOf(d.day);
        return m === month || m < first || m >= now;
      })
    : waiting;
}
