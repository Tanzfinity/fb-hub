export const INVOICE_KINDS = ["deposit", "interim", "final", "credit"] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];
/** Written from a booking; a credit note is written from the invoice it corrects. */
export const BOOKING_KINDS = ["deposit", "interim", "final"] as const;
export const isInvoiceKind = (v: unknown): v is InvoiceKind =>
  INVOICE_KINDS.includes(v as InvoiceKind);

/** Where an invoice stands (private.ev_invoice_money). */
export const INVOICE_STATES = [
  "not_due",
  "due_soon",
  "overdue",
  "paid",
  "refund",
  "credited",
  "credit",
] as const;
export type InvoiceState = (typeof INVOICE_STATES)[number];
export const INVOICE_TONE = {
  not_due: "info",
  due_soon: "warning",
  overdue: "danger",
  paid: "success",
  refund: "warning",
  credited: "neutral",
  credit: "neutral",
} as const satisfies Record<InvoiceState, string>;

/** What stops a draft from being issued (private.ev_invoice_build). */
export const MISSING = [
  "settings",
  "vat",
  "client",
  "lines",
  "rate",
  "over",
  "covered",
  "taken_off",
  "total",
  "supply",
  "due",
  "credits",
  "reason",
  "final_first",
  "final_stands",
  "moved",
] as const;
export type Missing = (typeof MISSING)[number];
export type Warning = "deposit_not_invoiced" | "another_deposit" | "late_supply" | "no_bank";

export type InvoiceDraft = {
  client_name: string | null;
  client_company: string | null;
  client_address: string | null;
  reference: string | null;
  supply_on: string | null;
  due_on: string | null;
  notes: string | null;
  /** The invoice a credit note corrects. */
  credits: string | null;
  lines: {
    name: string;
    note: string | null;
    quantity: number;
    price_pence: number;
    /** Null: exempt or no VAT. -1 (in a draft only): not chosen yet. */
    vat_bp: number | null;
  }[];
};
export type RateSum = {
  vat_bp: number | null;
  gross_pence: number;
  net_pence: number;
  vat_pence: number;
};

/** An invoice as it was issued: every figure was worked out in the database and never changes. */
export type InvoiceContent = {
  kind: InvoiceKind;
  number?: string;
  demo: boolean;
  seller: {
    name: string;
    address: string;
    phone: string;
    email: string | null;
    company_number: string | null;
    vat_number: string | null;
  } | null;
  client: { name: string | null; company: string | null; address: string | null };
  event: { title: string; starts_at: string; ends_at: string; venue: string };
  reference: string | null;
  notes: string | null;
  issued_on: string;
  supply_on: string;
  due_on: string | null;
  credits: { id: string; number: string; issued_on: string } | null;
  lines: (InvoiceDraft["lines"][number] & { total_pence: number })[];
  lines_total_pence: number;
  taken_off: {
    id: string;
    number: string;
    kind: InvoiceKind;
    issued_on: string;
    gross_pence: number;
    vat_pence: number;
  }[];
  total_pence: number;
  rates: RateSum[];
  /** Null for a business that is not VAT registered: then VAT is not mentioned. */
  vat: { net_pence: number; vat_pence: number } | null;
  payment: {
    note: string | null;
    bank: { name: string; sort_code: string; account_number: string } | null;
  } | null;
};
export type InvoicePreview = InvoiceContent & {
  missing: Missing[];
  warnings: Warning[];
  /** The code of what was read: issuing is refused when anything in it differs by then. */
  check: string;
};

export const PAYMENT_METHODS = ["bank", "card", "cash", "cheque", "moved", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
