import { poundsToPence } from "@/core/money";
import { addDays } from "@/core/time";
import { parseWhole, type SheetSection } from "../constants";
import type { DraftContent } from "./types";

/** The proposal and contract editor's own form: text as typed, turned into the saved draft here. */
export const MAX_LINES = 60;
export const MAX_PAYMENTS = 6;
export const MAX_PRICE_PENCE = 10_000_000;

export type LineForm = {
  key: number;
  name: string;
  note: string;
  section: SheetSection;
  perPerson: boolean;
  quantity: string;
  price: string;
  /** Hundredths of a per cent; "" is exempt or no VAT. */
  vat: string;
};
export type PaymentForm = { key: number; dueOn: string; amount: string };
export type DraftForm = {
  clientName: string;
  clientCompany: string;
  clientAddress: string;
  guests: string;
  minimum: string;
  validUntil: string;
  notes: string;
  deposit: string;
  depositDueOn: string;
  payments: PaymentForm[];
  lines: LineForm[];
};
export type Problem =
  { what: "guests" | "minimum" | "deposit" } | { what: "line" | "payment"; n: number };

export const emptyLine = (key: number): LineForm => ({
  key,
  name: "",
  note: "",
  section: "other",
  perPerson: false,
  quantity: "1",
  price: "",
  vat: "2000",
});
export const nextKey = (rows: { key: number }[]) => Math.max(0, ...rows.map((r) => r.key)) + 1;

/** "45" → 4500, "-100" → -10000 (a discount), "0" → 0 (included). Null when it is not an amount. */
export function signedPence(input: string): number | null {
  const text = input.trim().replace(/^−/, "-");
  const minus = text.startsWith("-");
  const rest = minus ? text.slice(1) : text;
  const pence = /^[£\s]*0+(\.0{1,2})?$/.test(rest) ? 0 : poundsToPence(rest);
  if (pence === null || pence > MAX_PRICE_PENCE) return null;
  return minus && pence ? -pence : pence;
}
const pounds = (pence: number) => (pence / 100).toFixed(2);

/** A price without its VAT. For showing only: the document's VAT is worked out on its total. */
export const netPence = (pence: number, bp: number | null) =>
  Math.sign(pence) * Math.round((Math.abs(pence) * 10000) / (10000 + (bp ?? 0)));
export const rateText = (bp: number) => `${bp / 100}%`;

function whole(value: string, max = 10000): number | null {
  const n = parseWhole(value.trim());
  return n === null || Number.isNaN(n) || n < 1 || n > max ? null : n;
}

/** The running total while typing. The sums on the document itself are the database's. */
export function sums(form: Pick<DraftForm, "guests" | "lines">, vatRegistered: boolean) {
  const guests = whole(form.guests) ?? 0;
  const gross = new Map<number, number>();
  for (const l of form.lines) {
    const amount = (signedPence(l.price) ?? 0) * (l.perPerson ? guests : (whole(l.quantity) ?? 0));
    const bp = vatRegistered ? Number(l.vat || 0) : 0;
    gross.set(bp, (gross.get(bp) ?? 0) + amount);
  }
  let total = 0;
  let vat = 0;
  for (const [bp, amount] of gross) {
    total += amount;
    vat += Math.sign(amount) * Math.round((Math.abs(amount) * bp) / (10000 + bp));
  }
  return { total, vat };
}

export function toContent(
  form: DraftForm,
): { ok: true; content: DraftContent } | { ok: false; problem: Problem } {
  const stop = (problem: Problem) => ({ ok: false, problem }) as const;
  const text = (v: string) => v.trim() || null;
  const guests = whole(form.guests);
  if (guests === null) return stop({ what: "guests" });
  const minimum = form.minimum.trim() ? whole(form.minimum, guests) : null;
  if (form.minimum.trim() && minimum === null) return stop({ what: "minimum" });
  const deposit = form.deposit.trim() ? signedPence(form.deposit) : null;
  if ((form.deposit.trim() && deposit === null) || (deposit ?? 0) < 0)
    return stop({ what: "deposit" });

  const lines: DraftContent["lines"] = [];
  for (const [i, l] of form.lines.entries()) {
    if (!l.name.trim() && !l.price.trim() && !l.note.trim()) continue;
    const price = signedPence(l.price);
    const quantity = l.perPerson ? null : whole(l.quantity);
    if (!l.name.trim() || price === null || (!l.perPerson && quantity === null))
      return stop({ what: "line", n: i + 1 });
    lines.push({
      name: l.name.trim(),
      note: text(l.note),
      section: l.section,
      per_person: l.perPerson,
      quantity,
      price_pence: price,
      vat_bp: l.vat === "" ? null : Number(l.vat),
    });
  }
  const payments: DraftContent["payments"] = [];
  for (const [i, p] of form.payments.entries()) {
    if (!p.dueOn && !p.amount.trim()) continue;
    const amount = poundsToPence(p.amount);
    if (!p.dueOn || amount === null) return stop({ what: "payment", n: i + 1 });
    payments.push({ due_on: p.dueOn, amount_pence: amount });
  }
  return {
    ok: true,
    content: {
      client_name: text(form.clientName),
      client_company: text(form.clientCompany),
      client_address: text(form.clientAddress),
      guests,
      minimum,
      valid_until: form.validUntil || null,
      notes: text(form.notes),
      deposit_pence: deposit,
      deposit_due_on: form.depositDueOn || null,
      payments,
      lines,
    },
  };
}

export function fromContent(c: DraftContent): DraftForm {
  return {
    clientName: c.client_name ?? "",
    clientCompany: c.client_company ?? "",
    clientAddress: c.client_address ?? "",
    guests: String(c.guests),
    minimum: c.minimum === null ? "" : String(c.minimum),
    validUntil: c.valid_until ?? "",
    notes: c.notes ?? "",
    deposit: c.deposit_pence === null ? "" : pounds(c.deposit_pence),
    depositDueOn: c.deposit_due_on ?? "",
    payments: c.payments.map((p, i) => ({
      key: i + 1,
      dueOn: p.due_on,
      amount: pounds(p.amount_pence),
    })),
    lines: c.lines.map((l, i) => lineFrom(l, i + 1)),
  };
}

/** A line from a saved draft or from the price list. */
export function lineFrom(
  l: {
    name: string;
    note: string | null;
    section: string;
    per_person: boolean;
    quantity?: number | null;
    price_pence: number;
    vat_bp: number | null;
  },
  key: number,
): LineForm {
  return {
    key,
    name: l.name,
    note: l.note ?? "",
    section: l.section as SheetSection,
    perPerson: l.per_person,
    quantity: String(l.quantity ?? 1),
    price: pounds(l.price_pence),
    vat: l.vat_bp === null ? "" : String(l.vat_bp),
  };
}

/** A first draft from what the booking already says. */
export function startingDraft({
  guests,
  details: d,
  today,
}: {
  guests: number;
  details: {
    contact_name: string | null;
    company: string | null;
    deposit_pence: number | null;
    deposit_due_on: string | null;
    deposit_paid_on: string | null;
  } | null;
  today: string;
}): DraftForm {
  return {
    clientName: d?.contact_name ?? "",
    clientCompany: d?.company ?? "",
    clientAddress: "",
    guests: String(guests),
    minimum: "",
    validUntil: addDays(today, 14),
    notes: "",
    deposit: d?.deposit_pence ? pounds(d.deposit_pence) : "",
    depositDueOn: d?.deposit_due_on ?? "",
    payments: [],
    lines: [],
  };
}
