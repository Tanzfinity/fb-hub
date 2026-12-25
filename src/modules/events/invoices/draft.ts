import { parseWhole } from "../constants";
import { signedPence } from "../documents/draft";
import type { DocumentContent } from "../documents/types";
import type { InvoiceContent, InvoiceDraft, RateSum } from "./types";

/** The invoice editor's own form: text as typed, turned into the saved draft here. */
export type LineForm = {
  key: number;
  name: string;
  note: string;
  quantity: string;
  price: string;
  /** Hundredths of a per cent; "" is exempt or no VAT; "?" is not chosen yet. */
  vat: string;
};
export type InvoiceForm = {
  clientName: string;
  clientCompany: string;
  clientAddress: string;
  reference: string;
  supplyOn: string;
  dueOn: string;
  notes: string;
  lines: LineForm[];
};
export type Problem = { what: "line" | "rate"; n: number };
/** What the booking itself says (only people with events.manage can read it). */
type Details = {
  contact_name: string | null;
  company: string | null;
  deposit_pence: number | null;
  deposit_due_on: string | null;
} | null;

export const NOT_CHOSEN = "?";
export const emptyLine = (key: number): LineForm => ({
  key,
  name: "",
  note: "",
  quantity: "1",
  price: "",
  vat: NOT_CHOSEN,
});
const pounds = (pence: number) => (pence / 100).toFixed(2);
/** How "not chosen" is saved: null already means exempt or no VAT. */
const UNCHOSEN_BP = -1;
const rate = (bp: number | null) =>
  bp === null ? "" : bp === UNCHOSEN_BP ? NOT_CHOSEN : String(bp);
/** Agreed when the business was not VAT registered: that says nothing about a rate. */
const agreedRate = (d: DocumentContent, bp: number | null) => (d.vat ? rate(bp) : NOT_CHOSEN);
const text = (v: string) => v.trim() || null;
function quantity(value: string): number | null {
  const n = parseWhole(value.trim());
  return n === null || Number.isNaN(n) || n < 1 || n > 10_000 ? null : n;
}

export function toContent(
  form: InvoiceForm,
  vatRegistered: boolean,
  credits: string | null,
): { ok: true; content: InvoiceDraft } | { ok: false; problem: Problem } {
  const lines: InvoiceDraft["lines"] = [];
  for (const [i, l] of form.lines.entries()) {
    if (!l.name.trim() && !l.price.trim() && !l.note.trim()) continue;
    const price = signedPence(l.price);
    const count = quantity(l.quantity);
    if (!l.name.trim() || price === null || count === null)
      return { ok: false, problem: { what: "line", n: i + 1 } };
    if (vatRegistered && l.vat === NOT_CHOSEN)
      return { ok: false, problem: { what: "rate", n: i + 1 } };
    lines.push({
      name: l.name.trim(),
      note: text(l.note),
      quantity: count,
      price_pence: price,
      vat_bp: l.vat === "" ? null : l.vat === NOT_CHOSEN ? UNCHOSEN_BP : Number(l.vat),
    });
  }
  return {
    ok: true,
    content: {
      client_name: text(form.clientName),
      client_company: text(form.clientCompany),
      client_address: text(form.clientAddress),
      reference: text(form.reference),
      supply_on: form.supplyOn || null,
      due_on: form.dueOn || null,
      notes: text(form.notes),
      credits,
      lines,
    },
  };
}

const lineForms = (lines: InvoiceDraft["lines"]): LineForm[] =>
  lines.map((l, i) => ({
    key: i + 1,
    name: l.name,
    note: l.note ?? "",
    quantity: String(l.quantity),
    price: pounds(l.price_pence),
    vat: rate(l.vat_bp),
  }));

export function fromContent(c: InvoiceDraft): InvoiceForm {
  return {
    clientName: c.client_name ?? "",
    clientCompany: c.client_company ?? "",
    clientAddress: c.client_address ?? "",
    reference: c.reference ?? "",
    supplyOn: c.supply_on ?? "",
    dueOn: c.due_on ?? "",
    notes: c.notes ?? "",
    lines: lineForms(c.lines),
  };
}

/** The total while typing. The sums on the invoice itself are the database's. */
export const runningTotal = (lines: LineForm[]) =>
  lines.reduce((sum, l) => sum + (signedPence(l.price) ?? 0) * (quantity(l.quantity) ?? 0), 0);

function start(agreed: DocumentContent | null, d: Details): InvoiceForm {
  return {
    clientName: agreed?.client.name ?? d?.contact_name ?? "",
    clientCompany: agreed ? (agreed.client.company ?? "") : (d?.company ?? ""),
    clientAddress: agreed?.client.address ?? "",
    reference: "",
    supplyOn: "",
    dueOn: "",
    notes: "",
    lines: [],
  };
}

/** A deposit or a part payment, as agreed in the contract, the proposal or the booking. */
export function partDraft(
  kind: "deposit" | "interim",
  a: {
    agreed: DocumentContent | null;
    details: Details;
    name: string;
    event: string;
    /** How many part payments have been invoiced already. */
    issued: number;
    today: string;
  },
): InvoiceForm {
  const { agreed } = a;
  const next = agreed?.payments[a.issued];
  const amount =
    kind === "interim"
      ? next?.amount_pence
      : a.agreed
        ? a.agreed.deposit_pence
        : a.details?.deposit_pence;
  const due =
    kind === "interim"
      ? next?.due_on
      : a.agreed
        ? a.agreed.deposit_due_on
        : a.details?.deposit_due_on;
  // Only when every agreed line has the same rate: otherwise the person chooses.
  const rates = new Set(agreed?.lines.map((l) => agreedRate(agreed, l.vat_bp)));
  return {
    ...start(a.agreed, a.details),
    dueOn: due && due >= a.today ? due : "",
    lines: [
      {
        key: 1,
        name: a.name,
        note: a.event,
        quantity: "1",
        price: amount ? pounds(amount) : "",
        vat: rates.size === 1 ? [...rates][0] : NOT_CHOSEN,
      },
    ],
  };
}

/** Everything that was agreed. Per guest: the final number, and never fewer than the minimum. */
export function finalDraft(a: {
  agreed: DocumentContent | null;
  details: Details;
  finalGuests: number | null;
}): InvoiceForm {
  const { agreed } = a;
  const guests = Math.max(a.finalGuests ?? a.agreed?.guests ?? 0, a.agreed?.minimum ?? 0);
  return {
    ...start(a.agreed, a.details),
    lines: agreed?.lines.length
      ? agreed.lines.map((l, i) => ({
          key: i + 1,
          name: l.name,
          note: l.note ?? "",
          quantity: String(l.per_person ? guests : l.quantity),
          price: pounds(l.price_pence),
          vat: agreedRate(agreed, l.vat_bp),
        }))
      : [emptyLine(1)],
  };
}

/** What is still charged at each rate after the credit notes; rates with nothing left are out. */
export function leftPerRate(invoice: RateSum[], credits: RateSum[][]) {
  return invoice
    .map((r) => ({
      vat_bp: r.vat_bp,
      gross_pence:
        r.gross_pence -
        credits
          .flat()
          .filter((c) => c.vat_bp === r.vat_bp)
          .reduce((sum, c) => sum + c.gross_pence, 0),
    }))
    .filter((r) => r.gross_pence > 0);
}

/** Crediting everything repeats the invoice's lines; what is left of it is one line for each rate. */
export function creditDraft(a: {
  original: Pick<InvoiceContent, "client" | "reference" | "lines">;
  left: { vat_bp: number | null; gross_pence: number }[];
  /** The lines are all that was charged: nothing was taken off or credited. */
  whole: boolean;
  /** What a line says is credited: a credit note must describe it. */
  name: (vatBp: number | null) => string;
}): InvoiceForm {
  const { client, reference, lines } = a.original;
  return {
    clientName: client.name ?? "",
    clientCompany: client.company ?? "",
    clientAddress: client.address ?? "",
    reference: reference ?? "",
    supplyOn: "",
    dueOn: "",
    notes: "",
    lines: a.whole
      ? lineForms(lines)
      : a.left.map((l, i) => ({
          key: i + 1,
          name: a.name(l.vat_bp).slice(0, 120),
          note: "",
          quantity: "1",
          price: pounds(l.gross_pence),
          vat: rate(l.vat_bp),
        })),
  };
}
