"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Supabase,
} from "@/core/server-action";
import { loaded } from "@/lib/supabase/loaded";
import { BANK_HOLIDAY_REGIONS, standardBankHolidays } from "./bank-holidays";
import { recordWarnings } from "./leave-warnings";
import { needsConfirm } from "./requests/logic";

/**
 * Leave types, bank holidays and leave recorded by managers. Changing types and
 * bank holidays applies to the whole business, so it needs access to every
 * property (the database policies check the same).
 */

const NS = "rota.leave";
const ORG = {
  namespace: NS,
  module: "rota" as const,
  permissions: ["rota.manage" as const, "locations.access_all" as const],
};
const MANAGE = { namespace: NS, module: "rota" as const, permissions: ["rota.manage" as const] };
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const blank = (v: unknown) => (v === "" || v === null || v === undefined ? null : v);
const on = (fd: FormData, k: string) => fd.get(k) === "on";

const typeSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    payType: z.enum(["paid", "unpaid", "statutory"]),
    payMultiplier: z.coerce.number().min(0).max(3),
    usesAllowance: z.boolean(),
    countsAsWorked: z.boolean(),
    needsApproval: z.boolean(),
    staffCanRequest: z.boolean(),
    attendanceKind: z.preprocess(blank, z.enum(["no_show", "unplanned"]).nullable()),
    reasonRequired: z.boolean(),
    reasonPrompt: z.preprocess(blank, z.string().trim().max(120).nullable()),
  })
  .refine((d) => d.payType === "paid" || !d.usesAllowance);

function readType(fd: FormData) {
  return typeSchema.safeParse({
    name: fd.get("name"),
    payType: fd.get("payType"),
    payMultiplier: fd.get("payMultiplier") || 1,
    usesAllowance: on(fd, "usesAllowance"),
    countsAsWorked: on(fd, "countsAsWorked"),
    needsApproval: on(fd, "needsApproval"),
    staffCanRequest: on(fd, "staffCanRequest"),
    attendanceKind: fd.get("attendanceKind"),
    reasonRequired: on(fd, "reasonRequired"),
    reasonPrompt: fd.get("reasonPrompt"),
  });
}

function typeValues(d: z.infer<typeof typeSchema>) {
  return {
    name: d.name,
    pay_type: d.payType,
    pay_multiplier: d.payType === "paid" ? d.payMultiplier : 1,
    uses_allowance: d.usesAllowance,
    counts_as_worked: d.countsAsWorked,
    needs_approval: d.needsApproval,
    staff_can_request: d.staffCanRequest,
    attendance_kind: d.attendanceKind,
    reason_required: d.reasonRequired,
    reason_prompt: d.reasonPrompt || null,
  };
}

export async function addLeaveType(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const parsed = readType(fd);
    if (!parsed.success) throw new ActionError(t("errors.type"));
    const { error } = await supabase
      .from("leave_types")
      .insert({ organisation_id: ws.organisation.id, ...typeValues(parsed.data) });
    if (error) await throwDbError(error);
    return { message: t("typeAdded") };
  });
}

export async function saveLeaveType(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("typeId"));
    const parsed = readType(fd);
    if (!id.success) return invalidInput();
    if (!parsed.success) throw new ActionError(t("errors.type"));
    const { data, error } = await supabase
      .from("leave_types")
      .update(typeValues(parsed.data))
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("typeSaved") };
  });
}

/** Archives a type (or brings it back). Archived types can't be chosen for new leave. */
export async function archiveLeaveType(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("typeId"));
    if (!id.success) return invalidInput();
    const restore = fd.get("restore") === "1";
    const { data, error } = await supabase
      .from("leave_types")
      .update({ archived_at: restore ? null : new Date().toISOString() })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: restore ? t("typeRestored") : t("typeArchived") };
  });
}

/** Deletes a type nobody has used; a type in use must be archived instead. */
export async function deleteLeaveType(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("typeId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("leave_types")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error?.code === "23503") throw new ActionError(t("errors.typeInUse"));
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("typeDeleted") };
  });
}

async function upsertSettings(
  supabase: Supabase,
  org: string,
  values: { bank_holiday_region?: string; leave_day_hours?: number },
) {
  const { data: existing } = await supabase
    .from("rota_settings")
    .select("organisation_id")
    .eq("organisation_id", org)
    .maybeSingle();
  const { error } = existing
    ? await supabase.from("rota_settings").update(values).eq("organisation_id", org)
    : await supabase.from("rota_settings").insert({ organisation_id: org, ...values });
  if (error) await throwDbError(error);
}

export async function saveLeaveSettings(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        region: z.enum(BANK_HOLIDAY_REGIONS as [string, ...string[]]),
        hours: z.coerce.number().gt(0).max(24),
      })
      .safeParse({ region: fd.get("region"), hours: fd.get("leaveDayHours") });
    if (!parsed.success) return invalidInput();
    await upsertSettings(supabase, ws.organisation.id, {
      bank_holiday_region: parsed.data.region,
      leave_day_hours: parsed.data.hours,
    });
    return { message: t("settingsSaved") };
  });
}

/** Adds the standard bank holidays for a year (days already listed are kept). */
export async function addStandardBankHolidays(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const year = z.coerce.number().int().min(2020).max(2100).safeParse(fd.get("year"));
    if (!year.success) return invalidInput();
    const { data: settings } = await loaded(
      supabase
        .from("rota_settings")
        .select("bank_holiday_region")
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    const region = (settings?.bank_holiday_region ?? "england_wales") as Parameters<
      typeof standardBankHolidays
    >[1];
    const th = t as unknown as (k: string) => string;
    const rows = standardBankHolidays(year.data, region).map((h) => ({
      organisation_id: ws.organisation.id,
      holiday_on: h.date,
      name: th(`names.${h.key}`),
    }));
    const { error } = await supabase
      .from("bank_holidays")
      .upsert(rows, { onConflict: "organisation_id,holiday_on", ignoreDuplicates: true });
    if (error) await throwDbError(error);
    return { message: t("bankHolidaysAdded", { year: year.data }) };
  });
}

export async function addBankHoliday(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ date: z.string().regex(DATE), name: z.string().trim().min(1).max(60) })
      .safeParse({ date: fd.get("date"), name: fd.get("name") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.from("bank_holidays").insert({
      organisation_id: ws.organisation.id,
      holiday_on: parsed.data.date,
      name: parsed.data.name,
    });
    if (error) await throwDbError(error);
    return { message: t("bankHolidayAdded") };
  });
}

export async function removeBankHoliday(_: ActionResult, fd: FormData) {
  return runAction(fd, ORG, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("holidayId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("bank_holidays")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("bankHolidayRemoved") };
  });
}

const recordSchema = z.object({
  membershipId: z.uuid(),
  typeId: z.uuid(),
  startsOn: z.string().regex(DATE),
  endsOn: z.string().regex(DATE),
  hours: z.preprocess(blank, z.coerce.number().gt(0).max(24).nullable()),
  note: z.string().trim().max(300).default(""),
});

/** A manager records leave or an absence for someone in their team (approved at once). */
export async function recordLeave(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = recordSchema.safeParse({
      membershipId: fd.get("membershipId"),
      typeId: fd.get("typeId"),
      startsOn: fd.get("startsOn"),
      endsOn: fd.get("endsOn"),
      hours: fd.get("hours"),
      note: fd.get("note") ?? "",
    });
    if (!parsed.success) throw new ActionError(t("errors.record"));
    const d = parsed.data;
    if (d.endsOn < d.startsOn) throw new ActionError(t("errors.dates"));
    // As in the rota leave window: unavailability and cover need an explicit confirm.
    const warnings = await recordWarnings(supabase, {
      org: ws.organisation.id,
      membershipId: d.membershipId,
      from: d.startsOn,
      to: d.endsOn,
    });
    if (needsConfirm(warnings) && !on(fd, "confirmCover"))
      throw new ActionError(
        t("errors.confirmCover", {
          unavailable: warnings.unavailability.length,
          team: warnings.teamOff,
        }),
      );
    const { error } = await supabase.rpc("record_leave", {
      p_org: ws.organisation.id,
      p_membership: d.membershipId,
      p_type: d.typeId,
      p_from: d.startsOn,
      p_to: d.endsOn,
      p_hours: d.hours,
      p_note: d.note || null,
    });
    if (error) await throwDbError(error);
    return { message: t("recorded") };
  });
}

/** A manager withdraws leave they recorded (for example, a no-show recorded by mistake). */
export async function withdrawRecordedLeave(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("leaveId"));
    if (!id.success) return invalidInput();
    // Managers in scope only, never their own leave; checked by the function.
    const { error } = await supabase.rpc("cancel_leave", { p_id: id.data });
    if (error) await throwDbError(error);
    return { message: t("withdrawn") };
  });
}
