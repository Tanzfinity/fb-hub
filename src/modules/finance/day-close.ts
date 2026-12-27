import type { PayType } from "./close";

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
  paid_out: { id: string; what: string; pence: number; bill_id: string | null }[];
  /** Said on the day. */
  reason: string | null;
  /** Said by whoever counted. */
  said: string | null;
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
export const cardDifferenceOf = (till: DayTill) => less(till.card_pence, till.card_reported);

export function dayTotals(
  day: Pick<DayFigures, "shut" | "sales" | "other" | "payments" | "tills">,
): DayTotals {
  const sales = day.sales.filter(
    (s) => s.at_till && s.status !== null && s.status !== "not_connected",
  );
  const tills = day.tills.filter((t) => t.used);
  const cards = tills.filter(takesCards);
  const none = day.shut && sales.length === 0;
  const net = none ? 0 : sum(sales.map((s) => s.net_pence));
  const vat = none ? 0 : sum(sales.map((s) => s.vat_pence));
  const gross = plus(net, vat);
  const toAccountFor = plus(
    gross,
    day.other.reduce((a, o) => a + o.pence, 0),
  );
  const cashReported = sum(tills.map((t) => t.cash_reported));
  const cardReported = cards.length ? sum(cards.map((t) => t.card_reported)) : 0;
  const reported = plus(
    plus(cashReported, cardReported),
    day.payments.length ? sum(day.payments.map((p) => p.pence)) : 0,
  );
  const toBank = sum(tills.map((t) => less(t.counted_pence, t.float_pence)));
  const paidOut = day.tills.reduce((a, t) => a + paidOutOf(t), 0);
  const cashCounted = plus(
    toBank,
    tills.reduce((a, t) => a + paidOutOf(t), 0),
  );
  const cardCounted = cards.length ? sum(cards.map((t) => t.card_pence)) : 0;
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
