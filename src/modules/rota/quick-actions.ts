"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { addDays, londonLocalToIso } from "@/core/time";
import { shiftTimes } from "./week";

/**
 * Quick edits from the manager's week grid: add a shift in a cell, change who
 * works a shift, remove a shift, record same-day leave and mark days off.
 * Called directly from the cell menus (not forms). Every write runs under the
 * manager's RLS, so department scoping applies as everywhere else.
 */

const MANAGE = {
  namespace: "rota",
  module: "rota" as const,
  permissions: ["rota.manage" as const],
};
const blank = (v: unknown) => (v === "" || v === null || v === undefined ? null : v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const failed = (): ActionResult => ({ status: "error", message: "", at: Date.now() });

/** UTC bounds of the London days from `from` to `to` inclusive. */
const dayRange = (from: string, to: string) => ({
  start: londonLocalToIso(`${from}T00:00`)!,
  end: londonLocalToIso(`${addDays(to, 1)}T00:00`)!,
});

const quickShiftSchema = z.object({
  orgSlug: z.string(),
  locationId: z.uuid(),
  membershipId: z.uuid(),
  departmentId: z.preprocess(blank, z.uuid().nullable()),
  date: z.string().regex(DATE),
  start: z.string().regex(TIME),
  end: z.string().regex(TIME),
  breakMinutes: z.coerce.number().int().min(0).max(180),
  roleLabel: z.string().trim().max(60).default(""),
});

/** Adds a draft shift for one person on one day. */
export async function quickAddShift(input: z.input<typeof quickShiftSchema>) {
  const parsed = quickShiftSchema.safeParse(input);
  if (!parsed.success) return failed();
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const times = shiftTimes(d.date, d.start, d.end);
    if (!times) throw new ActionError(t("errors.shift"));
    const { error } = await supabase.from("shifts").insert({
      organisation_id: ws.organisation.id,
      location_id: d.locationId,
      membership_id: d.membershipId,
      department_id: d.departmentId,
      starts_at: times.startsAt,
      ends_at: times.endsAt,
      break_minutes: d.breakMinutes,
      role_label: d.roleLabel || null,
    });
    if (error) await throwDbError(error);
    // A shift on a marked day off replaces the day off.
    await supabase
      .from("rota_days_off")
      .delete()
      .eq("organisation_id", ws.organisation.id)
      .eq("membership_id", d.membershipId)
      .eq("day", d.date);
    return { message: t("shiftAdded") };
  });
}

const removeSchema = z.object({ orgSlug: z.string(), shiftId: z.uuid() });

/** Removes a shift without leaving the grid. */
export async function quickRemoveShift(input: z.input<typeof removeSchema>) {
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return failed();
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const { data, error } = await supabase
      .from("shifts")
      .delete()
      .eq("id", d.shiftId)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("quick.shiftRemoved") };
  });
}

const dayOffSchema = z.object({
  orgSlug: z.string(),
  locationId: z.uuid(),
  membershipId: z.uuid(),
  date: z.string().regex(DATE),
  off: z.boolean(),
});

/** Marks (or clears) a day off for someone with no shift that day. */
export async function setDayOff(input: z.input<typeof dayOffSchema>) {
  const parsed = dayOffSchema.safeParse(input);
  if (!parsed.success) return failed();
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const org = ws.organisation.id;
    if (!d.off) {
      const { error } = await supabase
        .from("rota_days_off")
        .delete()
        .eq("organisation_id", org)
        .eq("membership_id", d.membershipId)
        .eq("day", d.date);
      if (error) await throwDbError(error);
      return { message: t("quick.dayOffCleared") };
    }
    const { start, end } = dayRange(d.date, d.date);
    const { count } = await supabase
      .from("shifts")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", org)
      .eq("membership_id", d.membershipId)
      .gte("starts_at", start)
      .lt("starts_at", end);
    if (count) throw new ActionError(t("quick.errors.hasShifts"));
    const { error } = await supabase
      .from("rota_days_off")
      .upsert(
        { organisation_id: org, membership_id: d.membershipId, day: d.date },
        { onConflict: "membership_id,day", ignoreDuplicates: true },
      );
    if (error) await throwDbError(error);
    return { message: t("quick.dayOffMarked") };
  });
}

const leaveSchema = z.object({
  orgSlug: z.string(),
  locationId: z.uuid(),
  membershipId: z.uuid(),
  typeId: z.uuid(),
  startsOn: z.string().regex(DATE),
  endsOn: z.string().regex(DATE),
  openShifts: z.boolean(),
});

/**
 * Records leave (approved at once) from the grid. Optionally turns the person's
 * shifts at this property on those days into open shifts, so cover can be found.
 */
export async function quickLeave(input: z.input<typeof leaveSchema>) {
  const parsed = leaveSchema.safeParse(input);
  if (!parsed.success) return failed();
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    if (d.endsOn < d.startsOn) throw new ActionError(t("quick.errors.dates"));
    const org = ws.organisation.id;
    const { error } = await supabase.rpc("record_leave", {
      p_org: org,
      p_membership: d.membershipId,
      p_type: d.typeId,
      p_from: d.startsOn,
      p_to: d.endsOn,
      p_hours: null,
      p_note: null,
    });
    if (error) await throwDbError(error);
    // A day off on those days is replaced by the leave.
    await supabase
      .from("rota_days_off")
      .delete()
      .eq("organisation_id", org)
      .eq("membership_id", d.membershipId)
      .gte("day", d.startsOn)
      .lte("day", d.endsOn);
    let opened = 0;
    if (d.openShifts) {
      const { start, end } = dayRange(d.startsOn, d.endsOn);
      const { data, error: e } = await supabase
        .from("shifts")
        .update({ membership_id: null })
        .eq("organisation_id", org)
        .eq("location_id", d.locationId)
        .eq("membership_id", d.membershipId)
        .gte("starts_at", start)
        .lt("starts_at", end)
        .select("id");
      if (e) await throwDbError(e);
      opened = data?.length ?? 0;
    }
    return {
      message: opened ? t("quick.leaveRecordedOpened", { n: opened }) : t("quick.leaveRecorded"),
    };
  });
}
