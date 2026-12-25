import { z } from "zod";
import { addDays, formatDate } from "@/core/time";
import { rateText } from "../documents/draft";
import type { InvoiceContent, InvoiceKind, PaymentMethod } from "./types";

/**
 * The accountant's two files. Amounts are plain pounds and never negative: the type says whether a
 * row is an invoice or a credit note, a payment or a refund, as bookkeeping programs expect.
 */
const pounds = (pence: number) => (pence / 100).toFixed(2);

/** The days asked for, both included; at most about two years in one file. */
export const periodSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((p) => p.from <= p.to && p.to <= addDays(p.from, 735));

export type InvoiceFileRow = {
  kind: InvoiceKind;
  number: string;
  issued_on: string;
  due_on: string | null;
  content: InvoiceContent;
};
/** One row for each VAT rate of each invoice and credit note. */
export function invoiceRows(
  rows: InvoiceFileRow[],
  words: { type: (kind: InvoiceKind) => string; noVat: string },
): string[][] {
  return rows.flatMap(({ kind, number, issued_on, due_on, content: c }) =>
    c.rates.map((r) => [
      words.type(kind),
      number,
      formatDate(issued_on),
      formatDate(c.supply_on),
      due_on ? formatDate(due_on) : "",
      c.client.company ?? c.client.name ?? "",
      c.event.title,
      formatDate(c.event.starts_at),
      c.reference ?? "",
      r.vat_bp === null ? words.noVat : rateText(r.vat_bp),
      pounds(r.net_pence),
      pounds(r.vat_pence),
      pounds(r.gross_pence),
      c.credits?.number ?? "",
    ]),
  );
}

export type PaymentFileRow = {
  paid_on: string;
  refund: boolean;
  amount_pence: number;
  method: PaymentMethod;
  reference: string | null;
  reversed_at: string | null;
  number: string;
  client: string;
};
/** Entries that were reversed stay in, named as such and with the day, so an earlier file can still be explained. */
export function paymentRows(
  rows: PaymentFileRow[],
  words: {
    type: (refund: boolean, reversed: boolean) => string;
    method: (m: PaymentMethod) => string;
  },
): string[][] {
  return rows.map((p) => [
    words.type(p.refund, Boolean(p.reversed_at)),
    formatDate(p.paid_on),
    p.number,
    p.client,
    pounds(p.amount_pence),
    words.method(p.method),
    p.reference ?? "",
    p.reversed_at ? formatDate(p.reversed_at) : "",
  ]);
}
