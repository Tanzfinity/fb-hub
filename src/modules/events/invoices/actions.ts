"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { poundsToPence } from "@/core/money";
import { ActionError, invalidInput, runAction } from "@/core/server-action";
import { check, json, read, seenSchema } from "../action-input";
import {
  invoiceDraftSchema,
  invoiceKindSchema,
  invoiceSettingsSchema,
  keepSchema,
  paymentSchema,
  SETTINGS_FIELDS,
} from "./schemas";

/** Every action needs events.invoices; the database checks the property and the events team too. */
const INVOICES = {
  namespace: "events.invoices",
  module: "events" as const,
  permissions: ["events.invoices" as const],
};
/** The database asks for a reason when there is none; this only bounds it. */
const reversalReason = z.string().trim().max(300);
const fields = (fd: FormData, names: string[]) =>
  Object.fromEntries(names.map((k) => [k, fd.get(k) ?? undefined]));

export async function saveInvoiceSettings(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, t }) => {
    const parsed = invoiceSettingsSchema.safeParse(
      fields(fd, Object.keys(invoiceSettingsSchema.shape)),
    );
    if (!parsed.success) {
      const field = SETTINGS_FIELDS.find((f) => f === parsed.error.issues[0]?.path[0]);
      if (field) throw new ActionError(t(`settings.errors.${field}`));
      return invalidInput();
    }
    const d = parsed.data;
    const { error } = await supabase.rpc("ev_save_invoice_settings", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_payload: {
        legal_name: d.legalName,
        address: d.address,
        phone: d.phone,
        email: d.email,
        company_number: d.companyNumber,
        vat_number: d.vatNumber,
        payment_days: d.paymentDays,
        payment_note: d.paymentNote,
        bank_name: d.bankName,
        sort_code: d.sortCode,
        account_number: d.accountNumber,
        prefix: d.prefix,
        first_number: d.firstNumber,
      },
    });
    await check(error);
    return { message: t("settings.saved") };
  });
}

export async function saveInvoiceDraft(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, base }) => {
    const event = await read(z.uuid(), fd.get("eventId"));
    const kind = await read(invoiceKindSchema, fd.get("kind"));
    const { error } = await supabase.rpc("ev_save_invoice_draft", {
      p_org: ws.organisation.id,
      p_event: event,
      p_kind: kind,
      p_content: await read(invoiceDraftSchema, json(fd.get("content"))),
      p_seen: await read(seenSchema, fd.get("seen")),
    });
    await check(error);
    redirect(`${base}/events/${event}/invoices/${kind}/check`);
  });
}

/** Throws a draft away. It has no number yet, so nothing is missing from the series. */
export async function discardInvoiceDraft(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, base }) => {
    const event = await read(z.uuid(), fd.get("eventId"));
    const { error } = await supabase.rpc("ev_discard_invoice_draft", {
      p_org: ws.organisation.id,
      p_event: event,
      p_kind: await read(invoiceKindSchema, fd.get("kind")),
    });
    await check(error);
    redirect(`${base}/events/${event}?tab=invoices`);
  });
}

/** Gives the number and freezes the invoice, in one step. It can never be changed after this. */
export async function issueInvoice(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, base }) => {
    const { data, error } = await supabase.rpc("ev_issue_invoice", {
      p_org: ws.organisation.id,
      p_event: await read(z.uuid(), fd.get("eventId")),
      p_kind: await read(invoiceKindSchema, fd.get("kind")),
      // What is issued is what this person has just read, or nothing is.
      p_check: String(fd.get("read") ?? ""),
    });
    await check(error);
    redirect(`${base}/events/invoices/${(data as { id: string }).id}?issued=1`);
  });
}

/** Writes down money that moved somewhere else. Taventra Hub takes no payment. */
export async function recordPayment(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, t }) => {
    const d = await read(paymentSchema, fields(fd, Object.keys(paymentSchema.shape)));
    const amount = poundsToPence(d.amount);
    if (amount === null) throw new ActionError(t("payments.badAmount"));
    if (amount > 100_000_000) throw new ActionError(t("payments.tooMuch"));
    const { error } = await supabase.rpc("ev_record_payment", {
      p_org: ws.organisation.id,
      p_invoice: d.invoiceId,
      p_amount: amount,
      p_on: d.paidOn,
      p_method: d.method,
      p_reference: d.reference,
      p_refund: d.refund,
      p_over: d.over,
      p_seen: d.seen,
    });
    await check(error);
    return { message: t(d.refund ? "payments.refundSaved" : "payments.saved") };
  });
}

export async function reversePayment(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, t }) => {
    const { error } = await supabase.rpc("ev_reverse_payment", {
      p_org: ws.organisation.id,
      p_payment: await read(z.uuid(), fd.get("paymentId")),
      p_reason: await read(reversalReason, fd.get("reason")),
    });
    await check(error);
    return { message: t("payments.reversed") };
  });
}

/** The deposit of a booking that didn't happen stays with the business. Not a sale; the accountant decides the rest. */
export async function keepDeposit(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, t }) => {
    const d = await read(keepSchema, fields(fd, Object.keys(keepSchema.shape)));
    const amount = poundsToPence(d.amount);
    if (amount === null) throw new ActionError(t("payments.badAmount"));
    if (amount > 100_000_000) throw new ActionError(t("payments.tooMuch"));
    const { error } = await supabase.rpc("ev_keep_deposit", {
      p_org: ws.organisation.id,
      p_invoice: d.invoiceId,
      p_amount: amount,
      p_on: d.keptOn,
      p_seen: d.seen,
    });
    await check(error);
    return { message: t("kept.saved") };
  });
}

export async function takeBackKept(_: ActionResult, fd: FormData) {
  return runAction(fd, INVOICES, async ({ ws, supabase, t }) => {
    const { error } = await supabase.rpc("ev_take_back_kept", {
      p_org: ws.organisation.id,
      p_id: await read(z.uuid(), fd.get("keptId")),
    });
    await check(error);
    return { message: t("kept.takenBack") };
  });
}
