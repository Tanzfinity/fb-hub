"use server";

import { siteOrigin } from "@/lib/site-origin";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Supabase,
} from "@/core/server-action";
import {
  formatDate,
  isoToLondonLocal,
  londonLocalToIso,
  londonLocalToIsoKeeping,
} from "@/core/time";
import { coversWholeProperty } from "@/modules/rota/scope";
import { weekBounds } from "@/modules/rota/week";
import { breakMinutes } from "./attendance";
import { breakEdit } from "./break-edit";
import { seenEntry } from "./seen-entry";
import { twoStepOk } from "@/core/two-step";

/**
 * Time and attendance actions. Clock events go through database functions that
 * check the QR code or tablet link, the person's property and the module; they
 * record the device location and tell managers about lateness, missed breaks
 * and clocking far from the property.
 */

const NS = "time";
const CLOCK = {
  namespace: NS,
  module: "time_attendance" as const,
  permissions: ["time.clock" as const],
};
const MANAGE = {
  namespace: NS,
  module: "time_attendance" as const,
  permissions: ["time.manage" as const],
};
const blank = (v: unknown) => (v === "" || v === null || v === undefined ? null : v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const coords = {
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
  accuracy: z.number().min(0).max(100000).nullable(),
};

const clockSchema = z.object({
  orgSlug: z.string(),
  locationId: z.uuid(),
  action: z.enum(["in", "break_start", "break_end", "out"]),
  code: z.string().min(1).max(100),
  ...coords,
});

/** Clock in, start or end a break, or clock out from your own phone (QR properties). */
export async function clockAction(input: z.input<typeof clockSchema>): Promise<ActionResult> {
  const parsed = clockSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, CLOCK, async ({ ws, supabase, t }) => {
    const { data, error } = await supabase.rpc("clock_action", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_action: d.action,
      p_code: d.code,
      p_lat: d.lat,
      p_lng: d.lng,
      p_accuracy: d.accuracy,
    });
    if (error) await throwDbError(error);
    const outside = Boolean((data as { outside?: boolean } | null)?.outside);
    return { message: t(outside ? `done.${d.action}Outside` : `done.${d.action}`) };
  });
}

const pinTarget = z.object({ orgSlug: z.string(), membershipId: z.uuid().optional() });

/** Your own clock-in PIN for the property tablet (issued by the system, never chosen). */
export async function showMyClockPin(input: { orgSlug: string }): Promise<ActionResult> {
  const parsed = pinTarget.safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  return runAction(
    { orgSlug: parsed.data.orgSlug },
    { ...CLOCK, revalidate: false },
    async ({ ws, supabase }) => {
      const { data, error } = await supabase.rpc("my_clock_pin", { p_org: ws.organisation.id });
      if (error) await throwDbError(error);
      return { message: "", value: String(data ?? "") };
    },
  );
}

/** A time manager shows a person's PIN (for someone who forgot it). Audited in the database. */
export async function showStaffClockPin(input: {
  orgSlug: string;
  membershipId: string;
}): Promise<ActionResult> {
  const parsed = pinTarget.required({ membershipId: true }).safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  return runAction(
    { orgSlug: parsed.data.orgSlug },
    { ...MANAGE, revalidate: false },
    async ({ supabase }) => {
      const { data, error } = await supabase.rpc("reveal_clock_pin", {
        p_membership: parsed.data.membershipId,
      });
      if (error) await throwDbError(error);
      return { message: "", value: String(data ?? "") };
    },
  );
}

/** A time manager gives a person a new PIN (the old one stops working at once). Audited. */
export async function issueStaffClockPin(input: {
  orgSlug: string;
  membershipId: string;
}): Promise<ActionResult> {
  const parsed = pinTarget.required({ membershipId: true }).safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  return runAction(
    { orgSlug: parsed.data.orgSlug },
    { ...MANAGE, revalidate: false },
    async ({ supabase, t }) => {
      const { data, error } = await supabase.rpc("issue_clock_pin", {
        p_membership: parsed.data.membershipId,
      });
      if (error) await throwDbError(error);
      return { message: t("pinCard.issued"), value: String(data ?? "") };
    },
  );
}

// Setting up a property ---------------------------------------------------------------

export async function saveClockSettings(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        locationId: z.uuid(),
        method: z.enum(["kiosk", "qr"]),
        latitude: z.preprocess(blank, z.coerce.number().min(-90).max(90).nullable()),
        longitude: z.preprocess(blank, z.coerce.number().min(-180).max(180).nullable()),
        radius: z.coerce.number().int().min(25).max(2000),
        autoApprove: z.boolean(),
        autoApproveMinutes: z.coerce.number().int().min(0).max(30),
      })
      .refine((v) => (v.latitude === null) === (v.longitude === null))
      .safeParse({
        ...Object.fromEntries(fd),
        autoApprove: fd.get("autoApprove") === "on",
        autoApproveMinutes: fd.get("autoApproveMinutes") || 5,
      });
    if (!parsed.success) throw new ActionError(t("errors.settings"));
    const d = parsed.data;
    if (!coversWholeProperty(ws, d.locationId)) throw new ActionError(t("errors.wholeProperty"));
    const values = {
      method: d.method,
      latitude: d.latitude,
      longitude: d.longitude,
      radius_m: d.radius,
      auto_approve: d.autoApprove,
      auto_approve_minutes: d.autoApproveMinutes,
    };
    const { data: existing } = await supabase
      .from("clock_settings")
      .select("location_id")
      .eq("location_id", d.locationId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle();
    const { error } = existing
      ? await supabase
          .from("clock_settings")
          .update(values)
          .eq("location_id", d.locationId)
          .eq("organisation_id", ws.organisation.id)
      : await supabase
          .from("clock_settings")
          .insert({ location_id: d.locationId, organisation_id: ws.organisation.id, ...values });
    if (error) await throwDbError(error);
    return { message: t("settingsSaved") };
  });
}

export async function rotateQr(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("locationId"));
    if (!id.success) return invalidInput();
    if (!coversWholeProperty(ws, id.data)) throw new ActionError(t("errors.wholeProperty"));
    const { error } = await supabase.rpc("rotate_clock_qr", { p_location: id.data });
    if (error) await throwDbError(error);
    return { message: t("qrRotated") };
  });
}

/** A new secret link for the property's tablet. Shown once; the old link stops working. */
export async function createKioskLink(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("locationId"));
    if (!id.success) return invalidInput();
    if (!coversWholeProperty(ws, id.data)) throw new ActionError(t("errors.wholeProperty"));
    const { data, error } = await supabase.rpc("create_kiosk_link", { p_location: id.data });
    if (error) await throwDbError(error);
    return { message: t("kioskCreated"), link: `${await siteOrigin()}/kiosk/${data}` };
  });
}

// Timesheets ----------------------------------------------------------------------------

/** One entry as it is now, with the break minutes the timesheet shows for it. */
async function readEntry(supabase: Supabase, org: string, id: string) {
  const [entryRes, breaksRes] = await Promise.all([
    supabase
      .from("time_entries")
      .select(
        "id, membership_id, shift_id, clock_in_at, clock_out_at, break_minutes_override, manager_note, status, no_clock_out",
      )
      .eq("id", id)
      .eq("organisation_id", org)
      .maybeSingle(),
    supabase.from("time_breaks").select("entry_id, started_at, ended_at").eq("entry_id", id),
  ]);
  if (entryRes.error) await throwDbError(entryRes.error);
  if (breaksRes.error) await throwDbError(breaksRes.error);
  const e = entryRes.data;
  if (!e) return null;
  const breaksTaken = breakMinutes(
    {
      id: e.id,
      membershipId: e.membership_id,
      shiftId: e.shift_id,
      clockInAt: e.clock_in_at,
      clockOutAt: e.clock_out_at,
      breakMinutesOverride: e.break_minutes_override,
      inOutside: false,
      outOutside: false,
      inDistanceM: null,
      status: e.status,
      noClockOut: e.no_clock_out,
    },
    (breaksRes.data ?? []).map((b) => ({
      entryId: b.entry_id,
      startedAt: b.started_at,
      endedAt: b.ended_at,
    })),
    new Date().toISOString(),
  );
  return { ...e, breaksTaken };
}

type EntryNow = NonNullable<Awaited<ReturnType<typeof readEntry>>>;

/** The page showed the entry as it is now; otherwise a colleague changed it and nothing is saved. */
function shownAsNow(fd: FormData, now: EntryNow): boolean {
  return (
    fd.get("seen") ===
    seenEntry({
      clockInAt: now.clock_in_at,
      clockOutAt: now.clock_out_at,
      breakMinutesOverride: now.break_minutes_override,
      managerNote: now.manager_note,
    })
  );
}

/**
 * Changes the entry only while it is still as it was read, so of two saves at the same moment the
 * second finds no row. Gives false then.
 */
async function updateAsRead(
  supabase: Supabase,
  org: string,
  now: EntryNow,
  values: {
    clock_in_at?: string;
    clock_out_at?: string;
    break_minutes_override?: number | null;
    manager_note?: string | null;
    status?: "approved";
  },
): Promise<boolean> {
  let q = supabase
    .from("time_entries")
    .update(values)
    .eq("id", now.id)
    .eq("organisation_id", org)
    .eq("status", now.status)
    .eq("clock_in_at", now.clock_in_at);
  q =
    now.clock_out_at === null ? q.is("clock_out_at", null) : q.eq("clock_out_at", now.clock_out_at);
  q =
    now.break_minutes_override === null
      ? q.is("break_minutes_override", null)
      : q.eq("break_minutes_override", now.break_minutes_override);
  q =
    now.manager_note === null ? q.is("manager_note", null) : q.eq("manager_note", now.manager_note);
  const { data, error } = await q.select("id");
  if (error) await throwDbError(error);
  return Boolean(data?.length);
}

export async function correctEntry(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        entryId: z.uuid(),
        clockIn: z.string().regex(LOCAL),
        clockOut: z.string().regex(LOCAL),
        breakMinutes: z.preprocess(blank, z.coerce.number().int().min(0).max(600).nullable()),
        note: z.string().trim().max(300),
      })
      .safeParse({
        entryId: fd.get("entryId"),
        clockIn: fd.get("clockIn"),
        clockOut: fd.get("clockOut"),
        breakMinutes: fd.get("breakMinutes"),
        note: fd.get("note") ?? "",
      });
    if (!parsed.success) throw new ActionError(t("errors.times"));
    const d = parsed.data;
    const now = await readEntry(supabase, ws.organisation.id, d.entryId);
    if (!now) return invalidInput();
    if (!shownAsNow(fd, now)) throw new ActionError(t("errors.changedSince"));
    // What was not changed stays exactly as it was clocked.
    const clockIn = londonLocalToIsoKeeping(d.clockIn, now.clock_in_at);
    const clockOut = londonLocalToIsoKeeping(d.clockOut, now.clock_out_at);
    if (!clockIn || !clockOut || Date.parse(clockOut) <= Date.parse(clockIn))
      throw new ActionError(t("errors.times"));
    // 01:00 to 01:59 doesn't exist on the night the clocks go forward.
    if (isoToLondonLocal(clockIn) !== d.clockIn || isoToLondonLocal(clockOut) !== d.clockOut)
      throw new ActionError(t("errors.noSuchTime"));
    const sameBreak = now.clock_out_at !== null && d.breakMinutes === now.breaksTaken;
    const saved = await updateAsRead(supabase, ws.organisation.id, now, {
      clock_in_at: clockIn,
      clock_out_at: clockOut,
      break_minutes_override: sameBreak ? now.break_minutes_override : d.breakMinutes,
      manager_note: d.note || null,
    });
    if (!saved) throw new ActionError(t("errors.changedSince"));
    return { message: t("entrySaved") };
  });
}

/**
 * Sets the break on a finished timesheet line: more, less or none. Cutting a
 * break pays more time, so it needs a note; managers cannot change their own.
 */
export async function setBreak(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        entryId: z.uuid(),
        minutes: z.coerce.number().int().min(0).max(600),
        note: z.string().trim().max(300),
      })
      .safeParse({
        entryId: fd.get("entryId"),
        minutes: fd.get("minutes"),
        note: fd.get("note") ?? "",
      });
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    const org = ws.organisation.id;
    const e = await readEntry(supabase, org, d.entryId);
    if (!e || e.status !== "completed" || e.membership_id === ws.membershipId)
      return invalidInput();
    if (!shownAsNow(fd, e)) throw new ActionError(t("errors.changedSince"));
    const current = e.breaksTaken;
    const edit = breakEdit({ current, next: d.minutes, spanMinutes: 0, young: false });
    if (edit.needsNote && d.note.length < 3) throw new ActionError(t("errors.breakNote"));
    const saved = await updateAsRead(supabase, org, e, {
      break_minutes_override: edit.next,
      ...(d.note ? { manager_note: d.note } : {}),
    });
    if (!saved) throw new ActionError(t("errors.changedSince"));
    return { message: t("breakSaved") };
  });
}

export async function approveEntry(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("entryId"));
    if (!id.success) return invalidInput();
    const now = await readEntry(supabase, ws.organisation.id, id.data);
    if (!now || now.status !== "completed") return invalidInput();
    if (!shownAsNow(fd, now)) throw new ActionError(t("errors.changedSince"));
    const saved = await updateAsRead(supabase, ws.organisation.id, now, { status: "approved" });
    if (!saved) throw new ActionError(t("errors.changedSince"));
    return { message: t("entryApproved") };
  });
}

/**
 * Takes back an approval so that the time can be corrected and approved again (pay access with
 * two-step sign-in; never your own). What was approved, and why it was reopened, stays on record.
 */
export async function reopenEntry(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...MANAGE, permissions: ["pay.manage" as const] },
    async ({ ws, supabase, t }) => {
      const id = z.uuid().safeParse(fd.get("entryId"));
      if (!id.success) return invalidInput();
      if (!twoStepOk(ws)) throw new ActionError(t("errors.reopenTwoStep"));
      const reason = z.string().trim().min(3).max(300).safeParse(fd.get("reason"));
      if (!reason.success) throw new ActionError(t("errors.reopenReason"));
      const { data, error } = await supabase.rpc("reopen_timesheet_entry", {
        p_entry: id.data,
        p_reason: reason.data,
      });
      if (error) await throwDbError(error);
      return {
        message: data ? t("entryReopenedExported", { date: formatDate(data) }) : t("entryReopened"),
      };
    },
  );
}

/** Approves every finished entry of the week at a property (other than your own). */
export async function approveWeek(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ locationId: z.uuid(), week: z.string().regex(DATE) })
      .safeParse({ locationId: fd.get("locationId"), week: fd.get("week") });
    if (!parsed.success) return invalidInput();
    const { startIso, endIso } = weekBounds(parsed.data.week);
    const { data, error } = await supabase
      .from("time_entries")
      .update({ status: "approved" })
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", parsed.data.locationId)
      .eq("status", "completed")
      .neq("membership_id", ws.membershipId)
      .gte("clock_in_at", startIso)
      .lt("clock_in_at", endIso)
      .select("id");
    if (error) await throwDbError(error);
    return { message: t("weekApproved", { count: data?.length ?? 0 }) };
  });
}

export async function addEntry(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ supabase, t }) => {
    const parsed = z
      .object({
        membershipId: z.uuid(),
        locationId: z.uuid(),
        clockIn: z.string().regex(LOCAL),
        clockOut: z.string().regex(LOCAL),
        breakMinutes: z.coerce.number().int().min(0).max(600),
        note: z.string().trim().max(300),
      })
      .safeParse({
        membershipId: fd.get("membershipId"),
        locationId: fd.get("locationId"),
        clockIn: fd.get("clockIn"),
        clockOut: fd.get("clockOut"),
        breakMinutes: fd.get("breakMinutes") || 0,
        note: fd.get("note") ?? "",
      });
    if (!parsed.success) throw new ActionError(t("errors.times"));
    const d = parsed.data;
    const clockIn = londonLocalToIso(d.clockIn);
    const clockOut = londonLocalToIso(d.clockOut);
    if (!clockIn || !clockOut) throw new ActionError(t("errors.times"));
    const { error } = await supabase.rpc("add_time_entry", {
      p_membership: d.membershipId,
      p_location: d.locationId,
      p_in: clockIn,
      p_out: clockOut,
      p_break_minutes: d.breakMinutes,
      p_note: d.note,
    });
    if (error) await throwDbError(error);
    return { message: t("entryAdded") };
  });
}

/** "They worked it": adds the time for a finished shift nobody clocked, exactly as rostered. */
export async function addTimeForShift(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("shiftId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase.rpc("add_time_for_shift", { p_shift: id.data });
    if (error) await throwDbError(error);
    return { message: t("workedAdded") };
  });
}

/**
 * Creates timesheets from the published rota for the shifts the manager ticked
 * in the preview. Only finished shifts with no time recorded get one; time
 * already recorded is never changed (checked again in the database).
 */
export async function createTimesheetsFromRota(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ supabase, t }) => {
    const parsed = z
      .object({
        locationId: z.uuid(),
        week: z.string().regex(DATE),
        shiftIds: z.array(z.uuid()).min(1).max(500),
      })
      .safeParse({
        locationId: fd.get("locationId"),
        week: fd.get("week"),
        shiftIds: fd.getAll("shiftId"),
      });
    if (!parsed.success) throw new ActionError(t("fromRota.chooseOne"));
    const { data, error } = await supabase.rpc("create_timesheets_from_shifts", {
      p_location: parsed.data.locationId,
      p_week: parsed.data.week,
      p_shift_ids: parsed.data.shiftIds,
    });
    if (error) await throwDbError(error);
    return { message: t("fromRota.created", { count: data ?? 0 }) };
  });
}
