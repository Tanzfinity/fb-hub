import "server-only";
import { fetchAll } from "@/lib/supabase/fetch-all";
import type { Supabase } from "@/core/server-action";
import type { DocumentContent } from "../documents/types";
import type {
  InvoiceContent,
  InvoiceDraft,
  InvoiceKind,
  InvoiceState,
  PaymentMethod,
  RateSum,
} from "./types";

export async function loadInvoiceSettings(supabase: Supabase, org: string, location: string) {
  const [settings, used] = await Promise.all([
    supabase
      .from("ev_invoice_settings")
      .select(
        "legal_name, address, phone, email, company_number, vat_number, payment_days, payment_note, bank_name, sort_code, account_number, prefix, first_number",
      )
      .eq("organisation_id", org)
      .eq("location_id", location)
      .maybeSingle(),
    supabase
      .from("ev_invoices")
      .select("id")
      .eq("organisation_id", org)
      .eq("location_id", location)
      .limit(1),
  ]);
  return {
    settings: settings.data,
    /** The prefix and first number stay as they are once a number has been given. */
    numbered: Boolean(used.data?.length),
    failed: Boolean(settings.error || used.error),
  };
}
export type InvoiceSettings = Awaited<ReturnType<typeof loadInvoiceSettings>>["settings"];

export async function loadInvoiceDrafts(supabase: Supabase, org: string, event: string) {
  const { data, error } = await supabase
    .from("ev_invoice_drafts")
    .select("kind, content, updated_at")
    .eq("organisation_id", org)
    .eq("event_id", event);
  const drafts = (data ?? []).map((d) => ({
    kind: d.kind as InvoiceKind,
    content: d.content as unknown as InvoiceDraft,
    updatedAt: d.updated_at as string,
  }));
  return { drafts, failed: Boolean(error) };
}

export type BookingInvoice = {
  invoice_id: string;
  kind: InvoiceKind;
  number: string;
  issued_on: string;
  due_on: string | null;
  state: InvoiceState;
  /** Null for people who may see only where an invoice stands. */
  total_pence: number | null;
  balance_pence: number | null;
  /** Not a credit note, and not credited in full. Money to refund can hide that in the state. */
  stands: boolean;
};
/** Every invoice and credit note of a booking, newest first, each with where it stands now. */
export async function loadBookingInvoices(supabase: Supabase, org: string, event: string) {
  const { data, error } = await supabase.rpc("ev_invoice_states", { p_org: org, p_event: event });
  return { invoices: (data ?? []) as BookingInvoice[], failed: Boolean(error) };
}

/** What the organiser accepted: the contract, or else the proposal. Null when there is neither. */
export async function loadAgreed(supabase: Supabase, org: string, event: string) {
  const { data, error } = await supabase
    .from("ev_documents")
    .select("kind, version, content")
    .eq("organisation_id", org)
    .eq("event_id", event)
    .not("accepted_at", "is", null)
    .order("kind") // contract comes before proposal
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  return {
    agreed: (data?.content ?? null) as unknown as DocumentContent | null,
    kind: (data?.kind ?? null) as "contract" | "proposal" | null,
    failed: Boolean(error),
  };
}

export type InvoiceRow = {
  id: string;
  event_id: string;
  location_id: string;
  kind: InvoiceKind;
  number: string;
  total_pence: number;
  issued_on: string;
  due_on: string | null;
  credits_id: string | null;
  issued_by: string | null;
  content: InvoiceContent;
};
/** One invoice. The database shows it only to people who may work with invoices at its property. */
export async function loadInvoice(supabase: Supabase, org: string, id: string) {
  const { data, error } = await supabase
    .from("ev_invoices")
    .select(
      "id, event_id, location_id, kind, number, total_pence, issued_on, due_on, credits_id, issued_by, content",
    )
    .eq("organisation_id", org)
    .eq("id", id)
    .maybeSingle();
  // An invoice must not look as if it never existed because a read failed.
  if (error) throw new Error(`ev_invoices: ${error.code}`);
  return data as unknown as InvoiceRow | null;
}

export async function loadCredits(supabase: Supabase, org: string, invoice: string) {
  const { data, error } = await supabase
    .from("ev_invoices")
    .select("id, number, issued_on, total_pence, rates:content->rates")
    .eq("organisation_id", org)
    .eq("credits_id", invoice)
    .order("seq");
  return {
    credits: (data ?? []) as unknown as {
      id: string;
      number: string;
      issued_on: string;
      total_pence: number;
      rates: RateSum[];
    }[],
    failed: Boolean(error),
  };
}

export type Payment = {
  id: string;
  refund: boolean;
  amount_pence: number;
  paid_on: string;
  method: PaymentMethod;
  reference: string | null;
  recorded_by: string | null;
  recorded_at: string;
  reversed_by: string | null;
  reversed_at: string | null;
  reversed_reason: string | null;
};
export async function loadPayments(supabase: Supabase, org: string, invoice: string) {
  const { data, error } = await supabase
    .from("ev_invoice_payments")
    .select(
      "id, refund, amount_pence, paid_on, method, reference, recorded_by, recorded_at, reversed_by, reversed_at, reversed_reason",
    )
    .eq("organisation_id", org)
    .eq("invoice_id", invoice)
    .order("paid_on")
    .order("recorded_at")
    .order("id");
  return { payments: (data ?? []) as Payment[], failed: Boolean(error) };
}

/** What was said of a deposit without a sale. left_pence null: the booking is on, so nothing is asked. */
export type DepositAnswers = {
  left_pence: number | null;
  kept_pence: number;
  kept: {
    id: string;
    pence: number;
    day: string;
    by: string | null;
    taken_back_at: string | null;
    taken_back_by: string | null;
  }[];
};
export async function loadDepositAnswers(supabase: Supabase, org: string, invoice: string) {
  const { data, error } = await supabase.rpc("ev_deposit_answers", {
    p_org: org,
    p_invoice: invoice,
  });
  return { answers: data as unknown as DepositAnswers | null, failed: Boolean(error) };
}

export type ListedInvoice = {
  invoice_id: string;
  event_id: string;
  kind: InvoiceKind;
  number: string;
  seq: number;
  issued_on: string;
  due_on: string | null;
  total_pence: number;
  credited_pence: number;
  paid_pence: number;
  balance_pence: number;
  state: InvoiceState;
  client: string;
  event_title: string;
  event_on: string;
};
export async function loadInvoiceList(supabase: Supabase, org: string, location: string) {
  const { data, error } = await fetchAll<ListedInvoice>(
    (from, to) =>
      supabase
        .rpc("ev_invoice_list", { p_org: org, p_location: location })
        .order("seq", { ascending: false })
        .range(from, to) as unknown as PromiseLike<{ data: ListedInvoice[] | null; error: null }>,
  );
  return { invoices: data ?? [], failed: Boolean(error) };
}
