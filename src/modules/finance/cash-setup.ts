import type { CashGap, CashMove } from "./cash-flow";

/** What the cash flow is set up with, and what each question says about it. Pure. */

export const SALES_LINES = [
  "sales_rooms",
  "sales_food_drink",
  "sales_events",
  "sales_spa",
  "sales_other",
] as const;
/** Used until somebody has checked them. */
export const USUAL_VAT_BP = 2000;

export type PaidBy = "direct_debit" | "transfer";
export type CashSettings = {
  lowest_pence: number | null;
  card_days: number;
  supplier_days: number;
  pay_every: "month" | "four_weeks" | "two_weeks" | "week" | null;
  pay_day: number | null;
  pay_start: string | null;
  hmrc_share_bp: number | null;
  hmrc_every: "month" | "quarter";
  hmrc_paid_by: PaidBy | null;
  vat_scheme: "none" | "standard" | "cash" | "other" | null;
  vat_every: 1 | 3;
  vat_quarter: 1 | 2 | 3 | null;
  vat_paid_by: PaidBy | null;
  sales_vat_bp: Partial<Record<(typeof SALES_LINES)[number], number>>;
  sales_from: "budget" | "recent" | null;
  tips_owed_pence: number | null;
  tips_on: string | null;
};
export type BankAccount = {
  id: string;
  name: string;
  overdraft_pence: number;
  on_day: string | null;
  pence: number | null;
  /** Where the balance was read; null: it was typed. */
  from: "xero" | null;
  /** Read from the accounting software from now on, also when its last balance was typed. */
  read: boolean;
};
export type CashPlan = {
  id: string;
  name: string;
  kind: "loan" | "company_tax" | "owner" | "new_money" | "vat_return" | "other";
  money_in: boolean;
  amount_pence: number;
  first_on: string;
  repeats: "once" | "week" | "month" | "quarter" | "year";
  last_on: string | null;
  vat_period: string | null;
};
export type CashSetup = {
  company_id: string | null;
  companies: { id: string; name: string }[];
  settings: CashSettings;
  accounts: BankAccount[];
  /** null: some account has no balance for the newest day, or there is none. */
  balance: { on_day: string; pence: number; has_day: boolean; overdraft: number } | null;
  /** Every account of that balance was read there; null: one or more were typed. */
  balance_from: "xero" | null;
  /** Typed accounts that could be one in the accounting software: no balance until somebody says which. */
  to_sort: string[];
  plans: CashPlan[];
  today: string;
  /** Who wrote their own tips down in Money held: some properties, all of several, or the only one (then the newest amount counts). */
  tips_use: "some" | "all" | "newest" | null;
};
export type LateInvoice = {
  id: string;
  event_id: string;
  number: string;
  pence: number;
  due_on: string;
  /** When somebody expects it after all. */
  on_day: string | null;
};
export type CashFlow = CashSetup & {
  moves: CashMove[];
  gaps: CashGap[];
  deposits: { event_day: string; pence: number }[];
  /** Money held for others besides deposits of events and tips. */
  vouchers: number;
  /** Vouchers without a recorded price: they count with the value that is left, an estimate. */
  vouchers_unpriced: { count: number; pence: number };
  /** Of the tips: the company's own amount, and how many properties no amount says anything about. */
  tips_note: { company_pence: number; missing: number };
  /** Purchases that wait for a decision: not in the forecast. */
  asked: { id: string; name: string; day: string; pence: number }[];
  late: LateInvoice[];
  last: { made_on: string; on_day: string; expected: number; entered: number } | null;
};

export const FIRST_QUESTIONS = ["balance", "sales", "pay", "plans", "vat"] as const;
export type FirstQuestion = (typeof FIRST_QUESTIONS)[number];

/** Loans and other planned money are never "missing": a business may have none. */
export function answered(s: CashSetup): Record<FirstQuestion, boolean> {
  return {
    balance: s.balance !== null,
    sales: s.settings.sales_from !== null,
    pay: s.settings.pay_every !== null,
    plans: s.plans.some((p) => p.kind !== "vat_return"),
    vat: s.settings.vat_scheme !== null,
  };
}
/** The question that is open when the page is: the first that a forecast can't do without. */
export const openQuestion = (s: CashSetup): FirstQuestion | null =>
  FIRST_QUESTIONS.find((q) => q !== "plans" && !answered(s)[q]) ?? null;

/** Whether a saved plan still has a payment to come. */
export const planIsOver = (p: CashPlan, today: string) =>
  p.repeats === "once" ? p.first_on < today : p.last_on !== null && p.last_on < today;
