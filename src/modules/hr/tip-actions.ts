"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { poundsToPence } from "@/core/money";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";

/** Tips. pay.manage at the property and two-step sign-in, in the database; a worker's own record needs neither. */
const OWN = { namespace: "hr.tips", module: "hr_pay" as const };
const OPTIONS = { ...OWN, permissions: ["pay.manage" as const] };
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** "2026-11" from a month box. */
const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .transform((m) => `${m}-01`);
const fields = (fd: FormData, names: string[]) =>
  Object.fromEntries(names.map((k) => [k, fd.get(k) ?? undefined]));

export async function startTips(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(fd, OPTIONS, async ({ ws, supabase, t, base }) => {
    const parsed = z
      .object({ location: z.uuid(), month })
      .safeParse(fields(fd, ["location", "month"]));
    if (!parsed.success) throw new ActionError(t("errors.start"));
    const pence = poundsToPence(String(fd.get("amount") ?? ""));
    if (!pence) throw new ActionError(t("errors.amount"));
    const { data, error } = await supabase.rpc("pay_tips_start", {
      p_org: ws.organisation.id,
      p_location: parsed.data.location,
      p_month: parsed.data.month,
      p_pence: pence,
    });
    if (error) await throwDbError(error);
    to = `${base}/staff/tips/${data}`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

const amount = z.number().int().min(0).max(10_000_000_000);
const payload = z.object({
  pence: amount,
  paid_how: z.enum(["payroll", "other"]),
  operator: z.string().trim().max(120),
  reason: z.string().trim().max(300),
  basis: z.string().max(64),
  shares: z
    .array(
      z.union([
        z.object({
          membership_id: z.uuid(),
          pence: amount,
          minutes: z.number().int().min(0).max(60_000).optional(),
        }),
        z.object({
          person: z.string().trim().min(2).max(120),
          agency: z.literal(true),
          position_id: z.uuid().optional(),
          minutes: z.number().int().min(0).max(60_000).optional(),
          pence: amount,
        }),
      ]),
    )
    .max(1000),
});

export async function saveTips(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    let raw: unknown;
    try {
      raw = JSON.parse(String(fd.get("payload")));
    } catch {
      return invalidInput();
    }
    const parsed = payload.safeParse(raw);
    const id = z.uuid().safeParse(fd.get("id"));
    const seen = z.coerce.number().int().safeParse(fd.get("version"));
    if (!parsed.success || !id.success || !seen.success) throw new ActionError(t("errors.shares"));
    const confirm = fd.get("confirm") === "1";
    const { error } = await supabase.rpc("pay_tips_save", {
      p_id: id.data,
      p_seen: seen.data,
      p_payload: parsed.data,
      p_confirm: confirm,
    });
    if (error) await throwDbError(error);
    return { message: t(confirm ? "confirmed" : "saved") };
  });
}

export async function reopenTips(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({
        id: z.uuid(),
        version: z.coerce.number().int(),
        reason: z.string().trim().min(3).max(300),
      })
      .safeParse(fields(fd, ["id", "version", "reason"]));
    if (!parsed.success) throw new ActionError(t("errors.reason"));
    const { error } = await supabase.rpc("pay_tips_reopen", {
      p_id: parsed.data.id,
      p_seen: parsed.data.version,
      p_reason: parsed.data.reason,
    });
    if (error) await throwDbError(error);
    return { message: t("reopened") };
  });
}

export async function dropTips(_: ActionResult, fd: FormData) {
  let to = "";
  const result = await runAction(fd, OPTIONS, async ({ supabase, base }) => {
    const id = z.uuid().safeParse(fd.get("id"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("pay_tips_drop", { p_id: id.data });
    if (error) await throwDbError(error);
    to = `${base}/staff/tips`;
  });
  if (to && result.status === "success") redirect(to);
  return result;
}

export async function markTipsPaid(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z.object({ id: z.uuid(), on: day }).safeParse(fields(fd, ["id", "on"]));
    if (!parsed.success) throw new ActionError(t("errors.day"));
    const { error } = await supabase.rpc("pay_tips_paid", {
      p_id: parsed.data.id,
      p_on: parsed.data.on,
    });
    if (error) await throwDbError(error);
  });
}

export async function saveTipPoints(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = z
      .record(z.uuid(), z.coerce.number().int().min(0).max(100))
      .safeParse(
        Object.fromEntries(
          [...fd.entries()].flatMap(([k, v]) => (k.startsWith("points_") ? [[k.slice(7), v]] : [])),
        ),
      );
    if (!parsed.success) throw new ActionError(t("errors.points"));
    const { error } = await supabase.rpc("pay_save_tip_points", {
      p_org: ws.organisation.id,
      p_points: parsed.data,
    });
    if (error) await throwDbError(error);
  });
}

export async function saveTipPolicy(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        title: z.string().trim().min(2).max(160),
        document: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
        consultedFrom: day,
        consultedTo: day,
        summary: z.string().trim().min(10).max(3000),
        startsOn: day,
        reviewBy: day,
      })
      .safeParse(
        fields(fd, [
          "title",
          "document",
          "consultedFrom",
          "consultedTo",
          "summary",
          "startsOn",
          "reviewBy",
        ]),
      );
    if (!parsed.success) throw new ActionError(t("errors.policy"));
    const d = parsed.data;
    const { error } = await supabase.rpc("pay_save_tip_policy", {
      p_org: ws.organisation.id,
      p_title: d.title,
      p_document: d.document,
      p_consulted_from: d.consultedFrom,
      p_consulted_to: d.consultedTo,
      p_summary: d.summary,
      p_starts_on: d.startsOn,
      p_review_by: d.reviewBy,
    });
    if (error) await throwDbError(error);
  });
}

export async function askTipRecord(_: ActionResult, fd: FormData) {
  return runAction(fd, OWN, async ({ ws, supabase, t }) => {
    const parsed = z.object({ from: month, to: month }).safeParse(fields(fd, ["from", "to"]));
    if (!parsed.success) throw new ActionError(t("errors.months"));
    const { error } = await supabase.rpc("pay_ask_tip_record", {
      p_org: ws.organisation.id,
      p_from: parsed.data.from,
      p_to: parsed.data.to,
    });
    if (error) await throwDbError(error);
    return { message: t("recordAsked") };
  });
}

export async function writeTipRequest(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = z
      .object({ membershipId: z.uuid(), from: month, to: month, askedOn: day })
      .safeParse(fields(fd, ["membershipId", "from", "to", "askedOn"]));
    if (!parsed.success) throw new ActionError(t("errors.request"));
    const { error } = await supabase.rpc("pay_write_tip_request", {
      p_membership: parsed.data.membershipId,
      p_from: parsed.data.from,
      p_to: parsed.data.to,
      p_asked_on: parsed.data.askedOn,
    });
    if (error) await throwDbError(error);
  });
}

export async function answerTipRequest(_: ActionResult, fd: FormData) {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("id"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("pay_answer_tip_request", { p_id: id.data });
    if (error) await throwDbError(error);
    return { message: t("recordGiven") };
  });
}
