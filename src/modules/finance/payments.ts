import { addDays } from "@/core/time";
import { parsePounds } from "./money";

/** Which bills are paid: records of payments somebody made. Taventra never pays anybody. Pure. */

/** How a bill was paid. Using a credit note is its own form. */
export const PAY_METHODS = ["bank", "card", "direct_debit", "cash", "other"] as const;
/** The database's own words: "before" was due before the business started recording payments. */
export type PayState = "paid" | "part_paid" | "unpaid" | "late" | "before";
/** The most bills that one payment may be recorded for. */
export const PAY_MOST = 200;

type Owed = {
  net_pence: number;
  vat_pence: number;
  /** null: payments are not recorded. */
  left_pence: number | null;
};
export const toPay = (b: Owed) => b.left_pence ?? b.net_pence + b.vat_pence;

type Dated = Owed & { due_date: string | null; pay_state: string | null; is_credit: boolean };
export type OwedKey = "late" | "week" | "month" | "later" | "undated";
/** Bills to pay by their last day: late, in the next 7 days, in 8 to 30 days, later, without a day. Empty groups are left out. */
export function owedGroups<B extends Dated>(bills: B[], today: string) {
  const [week, month] = [addDays(today, 7), addDays(today, 30)];
  const keyOf = (b: B): OwedKey =>
    b.due_date === null
      ? "undated"
      : b.due_date < today
        ? "late"
        : b.due_date < week
          ? "week"
          : b.due_date < month
            ? "month"
            : "later";
  const due = bills.filter((b) => !b.is_credit);
  return (["late", "week", "month", "later", "undated"] as const).flatMap((key) => {
    const list = due.filter((b) => keyOf(b) === key);
    return list.length ? [{ key, bills: list, pence: list.reduce((n, b) => n + toPay(b), 0) }] : [];
  });
}

export type PayRow = { id: string; seen: string; left: number };
/** Amounts typed for the ticked bills, by bill. */
export type Ticked = Record<string, string>;

const amountOf = (row: PayRow, typed: string) => {
  const read = parsePounds(typed);
  return read.ok && read.pence !== null && read.pence > 0 && read.pence <= row.left
    ? read.pence
    : null;
};
export function payTotals(rows: PayRow[], ticked: Ticked) {
  const mine = rows.filter((r) => ticked[r.id] !== undefined);
  return {
    count: mine.length,
    pence: mine.reduce((n, r) => n + (amountOf(r, ticked[r.id]) ?? 0), 0),
    wrong: mine.filter((r) => amountOf(r, ticked[r.id]) === null).map((r) => r.id),
  };
}
/**
 * What public.fin_pay_bills() takes. books: what the person said about bills that are in the accounting software; nothing is said
 * of any other bill.
 */
export const payItems = (
  rows: PayRow[],
  ticked: Ticked,
  books: { bills: readonly string[]; said: boolean | null } = { bills: [], said: null },
) =>
  rows.flatMap((r) => {
    const pence = ticked[r.id] === undefined ? null : amountOf(r, ticked[r.id]);
    if (pence === null) return [];
    const item = { bill_id: r.id, amount_pence: pence, seen: r.seen };
    return books.said !== null && books.bills.includes(r.id)
      ? [{ ...item, in_books: books.said }]
      : [item];
  });

type Credited = Owed & {
  supplier_name: string;
  company_id: string;
  is_credit: boolean;
  approval: string;
};
const supplier = (b: Credited) => b.supplier_name.trim().toLowerCase();
/** For a bill the credit notes that can be used on it; for a credit note the bills. Only what is approved, where the business asks for that. */
export const creditsFor = <B extends Credited>(b: B, all: B[]) =>
  all.filter(
    (o) =>
      o.is_credit !== b.is_credit &&
      supplier(o) === supplier(b) &&
      o.company_id === b.company_id &&
      o.approval !== "waiting" &&
      o.approval !== "sent_back" &&
      toPay(o) > 0,
  );
