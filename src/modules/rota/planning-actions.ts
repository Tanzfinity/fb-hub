"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { addDays, isoToLondonLocal } from "@/core/time";
import { candidateContext } from "./data";
import { rankCandidates } from "./planning";
import { mondayOf, shiftTimes, weekBounds } from "./week";

/**
 * Rota planning actions: moving shifts, filling open shifts, templates,
 * staffing levels, swaps and rota settings. Every write runs under the
 * person's RLS; the database triggers keep shifts valid.
 */

const NS = "rota";
const MANAGE = { namespace: NS, module: "rota" as const, permissions: ["rota.manage" as const] };
const STAFF = { namespace: NS, module: "rota" as const };
const blank = (v: unknown) => (v === "" || v === null || v === undefined ? null : v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const weekday = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
const local = (iso: string) => isoToLondonLocal(iso);

// Drag and drop ------------------------------------------------------------------

const moveSchema = z.object({
  orgSlug: z.string(),
  shiftId: z.uuid(),
  membershipId: z.preprocess(blank, z.uuid().nullable()),
  date: z.string().regex(DATE),
  copy: z.boolean(),
});

/** Moves (or copies) a shift to another person and/or day, keeping its times. */
export async function moveShift(input: z.input<typeof moveSchema>): Promise<ActionResult> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const { data: s } = await supabase
      .from("shifts")
      .select(
        "id, location_id, department_id, starts_at, ends_at, break_minutes, break_start, role_label, notes",
      )
      .eq("id", d.shiftId)
      .eq("organisation_id", ws.organisation.id)
      .maybeSingle();
    if (!s) return invalidInput();
    const times = shiftTimes(
      d.date,
      local(s.starts_at).slice(11, 16),
      local(s.ends_at).slice(11, 16),
    );
    if (!times) return invalidInput();
    const values = {
      membership_id: d.membershipId,
      starts_at: times.startsAt,
      ends_at: times.endsAt,
    };
    if (d.copy) {
      const { error } = await supabase.from("shifts").insert({
        organisation_id: ws.organisation.id,
        location_id: s.location_id,
        department_id: s.department_id,
        break_minutes: s.break_minutes,
        break_start: s.break_start,
        role_label: s.role_label,
        notes: s.notes,
        ...values,
      });
      if (error) await throwDbError(error);
      return { message: t("shiftCopied") };
    }
    const { error } = await supabase.from("shifts").update(values).eq("id", s.id);
    if (error) await throwDbError(error);
    return { message: t("shiftMoved") };
  });
}

// Filling open shifts --------------------------------------------------------------

/** Gives an open shift to one person (from the suggestions). */
export async function assignShift(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ shiftId: z.uuid(), membershipId: z.uuid() })
      .safeParse({ shiftId: fd.get("shiftId"), membershipId: fd.get("membershipId") });
    if (!parsed.success) throw new ActionError(t("errors.choosePerson"));
    // The database checks the person is in the shift's department team, is free
    // then, and that this manager plans that department.
    const { data, error } = await supabase
      .from("shifts")
      .update({ membership_id: parsed.data.membershipId })
      .eq("id", parsed.data.shiftId)
      .eq("organisation_id", ws.organisation.id)
      .is("membership_id", null)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) throw new ActionError(t("errors.alreadyFilled"));
    // Anyone who asked to take this open shift hears it has been filled.
    await supabase
      .from("shift_claims")
      .update({ status: "declined" })
      .eq("shift_id", parsed.data.shiftId)
      .eq("organisation_id", ws.organisation.id)
      .eq("status", "pending");
    return { message: t("shiftAssigned") };
  });
}

const weekSchema = z.object({ locationId: z.uuid(), week: z.string().regex(DATE) });

/**
 * Fills this week's draft open shifts with the best free person for each:
 * not already working, not on leave or unavailable, with 11 hours' rest and
 * within 48 hours, preferring people below their contracted hours.
 */
export async function autoFillOpenShifts(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = weekSchema.safeParse({ locationId: fd.get("locationId"), week: fd.get("week") });
    if (!parsed.success) return invalidInput();
    const { locationId, week } = parsed.data;
    const { startIso, endIso } = weekBounds(week);
    const [{ data: open }, ctx] = await Promise.all([
      supabase
        .from("shifts")
        .select("id, starts_at, ends_at, break_minutes")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", locationId)
        .eq("status", "draft")
        .is("membership_id", null)
        .gte("starts_at", startIso)
        .lt("starts_at", endIso)
        .order("starts_at"),
      candidateContext(ws, locationId, week),
    ]);
    if (!open?.length) throw new ActionError(t("nothingToFill"));
    let filled = 0;
    for (const s of open) {
      const shift = {
        id: s.id,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        breakMinutes: s.break_minutes,
      };
      const best = rankCandidates({
        ...ctx,
        shift,
        people: ctx.people.map((p) => p.membershipId),
      }).find((c) => c.blockers.length === 0);
      if (!best) continue;
      const { error } = await supabase
        .from("shifts")
        .update({ membership_id: best.membershipId })
        .eq("id", s.id);
      if (error) continue;
      ctx.shifts.push({ ...shift, membershipId: best.membershipId });
      filled++;
    }
    return { message: t("filled", { filled, left: open.length - filled }) };
  });
}

// Templates ------------------------------------------------------------------------

/** Saves this week's shifts at a property as a reusable template. */
export async function saveTemplate(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = weekSchema
      .extend({ name: z.string().trim().min(1).max(80) })
      .safeParse({ locationId: fd.get("locationId"), week: fd.get("week"), name: fd.get("name") });
    if (!parsed.success) throw new ActionError(t("errors.templateName"));
    const { locationId, week, name } = parsed.data;
    const { startIso, endIso } = weekBounds(week);
    const { data: shifts, error } = await supabase
      .from("shifts")
      .select(
        "membership_id, department_id, starts_at, ends_at, break_minutes, break_start, role_label, notes, is_training",
      )
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId)
      .gte("starts_at", startIso)
      .lt("starts_at", endIso);
    if (error) await throwDbError(error);
    if (!shifts?.length) throw new ActionError(t("nothingToSave"));
    const { data: tpl, error: tplError } = await supabase
      .from("rota_templates")
      .insert({ organisation_id: ws.organisation.id, location_id: locationId, name })
      .select("id")
      .single();
    if (tplError) await throwDbError(tplError);
    if (!tpl) return invalidInput();
    const { error: rowsError } = await supabase.from("rota_template_shifts").insert(
      shifts.map((s) => ({
        organisation_id: ws.organisation.id,
        template_id: tpl.id,
        weekday: weekday(local(s.starts_at).slice(0, 10)),
        start_time: local(s.starts_at).slice(11, 16),
        end_time: local(s.ends_at).slice(11, 16),
        break_minutes: s.break_minutes,
        break_start: s.break_start,
        membership_id: s.membership_id,
        department_id: s.department_id,
        role_label: s.role_label,
        notes: s.notes,
        is_training: s.is_training,
      })),
    );
    if (rowsError) await throwDbError(rowsError);
    return { message: t("templateSaved", { count: shifts.length }) };
  });
}

/** Adds a template's shifts to a week as drafts (clashing shifts are skipped). */
export async function applyTemplate(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ templateId: z.uuid(), week: z.string().regex(DATE) })
      .safeParse({ templateId: fd.get("templateId"), week: fd.get("week") });
    if (!parsed.success) return invalidInput();
    const monday = mondayOf(parsed.data.week);
    const [{ data: tpl }, { data: rows }] = await Promise.all([
      supabase
        .from("rota_templates")
        .select("id, location_id")
        .eq("id", parsed.data.templateId)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
      supabase
        .from("rota_template_shifts")
        .select(
          "weekday, start_time, end_time, break_minutes, break_start, membership_id, department_id, role_label, notes, is_training",
        )
        .eq("template_id", parsed.data.templateId),
    ]);
    if (!tpl) return invalidInput();
    let added = 0;
    for (const r of rows ?? []) {
      const times = shiftTimes(
        addDays(monday, r.weekday - 1),
        r.start_time.slice(0, 5),
        r.end_time.slice(0, 5),
      );
      if (!times) continue;
      const { error } = await supabase.from("shifts").insert({
        organisation_id: ws.organisation.id,
        location_id: tpl.location_id,
        membership_id: r.membership_id,
        department_id: r.department_id,
        starts_at: times.startsAt,
        ends_at: times.endsAt,
        break_minutes: r.break_minutes,
        break_start: r.break_start,
        role_label: r.role_label,
        notes: r.notes,
        is_training: r.is_training,
      });
      if (!error) added++;
    }
    return { message: t("templateApplied", { added, skipped: (rows?.length ?? 0) - added }) };
  });
}

export async function deleteTemplate(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("templateId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("rota_templates")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("templateDeleted") };
  });
}

// Staffing levels ------------------------------------------------------------------

export async function addRequirement(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        locationId: z.uuid(),
        departmentId: z.preprocess(blank, z.uuid().nullable()),
        weekdays: z.array(z.coerce.number().int().min(1).max(7)).min(1),
        start: z.string().regex(TIME),
        end: z.string().regex(TIME),
        headcount: z.coerce.number().int().min(1).max(50),
        roleLabel: z.string().trim().max(60),
      })
      .refine((d) => d.end > d.start)
      .safeParse({
        locationId: fd.get("locationId"),
        departmentId: fd.get("departmentId"),
        weekdays: fd.getAll("weekdays"),
        start: fd.get("start"),
        end: fd.get("end"),
        headcount: fd.get("headcount"),
        roleLabel: fd.get("roleLabel") ?? "",
      });
    if (!parsed.success) throw new ActionError(t("errors.requirement"));
    const d = parsed.data;
    const { error } = await supabase.from("staffing_requirements").insert(
      d.weekdays.map((w) => ({
        organisation_id: ws.organisation.id,
        location_id: d.locationId,
        department_id: d.departmentId,
        weekday: w,
        start_time: d.start,
        end_time: d.end,
        headcount: d.headcount,
        role_label: d.roleLabel || null,
      })),
    );
    if (error) await throwDbError(error);
    return { message: t("requirementSaved") };
  });
}

export async function removeRequirement(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("requirementId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("staffing_requirements")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("requirementRemoved") };
  });
}

// Rota settings ------------------------------------------------------------------------

export async function saveRotaSettings(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...MANAGE, permissions: ["rota.manage", "locations.access_all"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          swapsNeedApproval: z.boolean(),
          availabilityNeedsApproval: z.boolean(),
          leaveYearStartMonth: z.coerce.number().int().min(1).max(12),
          defaultLeaveDays: z.coerce.number().min(0).max(60),
        })
        .safeParse({
          swapsNeedApproval: fd.get("swapsNeedApproval") === "on",
          availabilityNeedsApproval: fd.get("availabilityNeedsApproval") === "on",
          leaveYearStartMonth: fd.get("leaveYearStartMonth"),
          defaultLeaveDays: fd.get("defaultLeaveDays"),
        });
      if (!parsed.success) return invalidInput();
      const values = {
        swaps_need_approval: parsed.data.swapsNeedApproval,
        availability_needs_approval: parsed.data.availabilityNeedsApproval,
        leave_year_start_month: parsed.data.leaveYearStartMonth,
        default_leave_days: parsed.data.defaultLeaveDays,
      };
      const { data: existing } = await supabase
        .from("rota_settings")
        .select("organisation_id")
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle();
      const { error } = existing
        ? await supabase
            .from("rota_settings")
            .update(values)
            .eq("organisation_id", ws.organisation.id)
        : await supabase
            .from("rota_settings")
            .insert({ organisation_id: ws.organisation.id, ...values });
      if (error) await throwDbError(error);
      return { message: t("settingsSaved") };
    },
  );
}

// Swaps and cover --------------------------------------------------------------------

/** Offers one of your shifts to a colleague, or to anyone at the property. */
export async function offerShift(_: ActionResult, fd: FormData) {
  return runAction(fd, STAFF, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        shiftId: z.uuid(),
        toMembershipId: z.preprocess(blank, z.uuid().nullable()),
        note: z.string().trim().max(200),
      })
      .safeParse({
        shiftId: fd.get("shiftId"),
        toMembershipId: fd.get("toMembershipId"),
        note: fd.get("note") ?? "",
      });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.from("shift_swaps").insert({
      organisation_id: ws.organisation.id,
      shift_id: parsed.data.shiftId,
      to_membership_id: parsed.data.toMembershipId,
      note: parsed.data.note || null,
    });
    if (error?.code === "23505") throw new ActionError(t("errors.alreadyOffered"));
    if (error) await throwDbError(error);
    return { message: t("offered") };
  });
}

/** Takes a shift that was offered, optionally giving one of yours back. */
export async function takeShift(_: ActionResult, fd: FormData) {
  return runAction(fd, STAFF, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ swapId: z.uuid(), returnShiftId: z.preprocess(blank, z.uuid().nullable()) })
      .safeParse({ swapId: fd.get("swapId"), returnShiftId: fd.get("returnShiftId") });
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase
      .from("shift_swaps")
      .update({ status: "accepted", return_shift_id: parsed.data.returnShiftId })
      .eq("id", parsed.data.swapId)
      .eq("organisation_id", ws.organisation.id)
      .select("status");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: data[0].status === "approved" ? t("takenApproved") : t("taken") };
  });
}

export async function withdrawOffer(_: ActionResult, fd: FormData) {
  return runAction(fd, STAFF, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("swapId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("shift_swaps")
      .update({ status: "cancelled" })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("offerWithdrawn") };
  });
}

export async function decideSwap(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ swapId: z.uuid(), decision: z.enum(["approved", "declined"]) })
      .safeParse({ swapId: fd.get("swapId"), decision: fd.get("decision") });
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase
      .from("shift_swaps")
      .update({ status: parsed.data.decision })
      .eq("id", parsed.data.swapId)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: parsed.data.decision === "approved" ? t("swapApproved") : t("swapDeclined") };
  });
}
