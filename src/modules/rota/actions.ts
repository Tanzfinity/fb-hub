"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { addDays } from "@/core/time";
import { shiftTimes, weekBounds } from "./week";

const NS = "rota";
const blank = (v: unknown) => (v === "" || v === null || v === undefined ? null : v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const shiftSchema = z.object({
  shiftId: z.preprocess(blank, z.uuid().nullable()),
  locationId: z.uuid(),
  membershipId: z.preprocess(blank, z.uuid().nullable()),
  departmentId: z.preprocess(blank, z.uuid().nullable()),
  date: z.string().regex(DATE),
  start: z.string().regex(TIME),
  end: z.string().regex(TIME),
  breakMinutes: z.coerce.number().int().min(0).max(180),
  roleLabel: z.string().trim().max(60).default(""),
  notes: z.string().trim().max(300).default(""),
  breakStart: z.preprocess(blank, z.string().regex(TIME).nullable()),
  repeatWeeks: z.preprocess(blank, z.coerce.number().int().min(0).max(12).nullable()),
  isTraining: z.preprocess((v) => v === "on", z.boolean()),
});

/** Adds a draft shift (optionally repeated weekly), or changes an existing one. */
export async function saveShift(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = shiftSchema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) throw new ActionError(t("errors.shift"));
      const d = parsed.data;
      const times = shiftTimes(d.date, d.start, d.end);
      if (!times) throw new ActionError(t("errors.shift"));
      const row = {
        location_id: d.locationId,
        membership_id: d.membershipId,
        department_id: d.departmentId,
        starts_at: times.startsAt,
        ends_at: times.endsAt,
        break_minutes: d.breakMinutes,
        role_label: d.roleLabel || null,
        notes: d.notes || null,
        break_start: d.breakMinutes > 0 ? d.breakStart : null,
        is_training: d.isTraining,
      };
      if (d.shiftId) {
        const { data, error } = await supabase
          .from("shifts")
          .update(row)
          .eq("id", d.shiftId)
          .eq("organisation_id", ws.organisation.id)
          .select("id");
        if (error) await throwDbError(error);
        if (!data?.length) return invalidInput();
        return { message: t("shiftSaved") };
      }
      const { error } = await supabase
        .from("shifts")
        .insert({ organisation_id: ws.organisation.id, ...row });
      if (error) await throwDbError(error);
      // Weekly repeats: each is a separate draft; any that would clash are skipped.
      let repeated = 0;
      for (let w = 1; w <= (d.repeatWeeks ?? 0); w++) {
        const next = shiftTimes(addDays(d.date, 7 * w), d.start, d.end);
        if (!next) continue;
        const { error: e } = await supabase.from("shifts").insert({
          organisation_id: ws.organisation.id,
          ...row,
          starts_at: next.startsAt,
          ends_at: next.endsAt,
        });
        if (!e) repeated++;
      }
      return {
        message: d.repeatWeeks
          ? t("shiftRepeated", { repeated, asked: d.repeatWeeks })
          : t("shiftAdded"),
      };
    },
  );
}

export async function deleteShift(_: ActionResult, fd: FormData) {
  let back: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, base }) => {
      const id = z.uuid().safeParse(fd.get("shiftId"));
      if (!id.success) return invalidInput();
      const { data, error } = await supabase
        .from("shifts")
        .delete()
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      const week = String(fd.get("week") ?? "");
      back = `${base}/rota${DATE.test(week) ? `?week=${week}` : ""}`;
    },
  );
  if (back && result.status === "success") redirect(back);
  return result;
}

const weekSchema = z.object({ locationId: z.uuid(), week: z.string().regex(DATE) });

export async function publishWeek(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = weekSchema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) return invalidInput();
      const { data, error } = await supabase.rpc("publish_rota", {
        p_organisation_id: ws.organisation.id,
        p_location_id: parsed.data.locationId,
        p_week_start: parsed.data.week,
      });
      if (error) await throwDbError(error);
      return { message: t("published", { count: data ?? 0 }) };
    },
  );
}

/** Copies last week's shifts at this property into this week as drafts. */
export async function copyPreviousWeek(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = weekSchema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) return invalidInput();
      const prev = weekBounds(addDays(parsed.data.week, -7));
      const { data: source, error } = await supabase
        .from("shifts")
        .select(
          "location_id, department_id, membership_id, starts_at, ends_at, break_minutes, role_label, notes, is_training",
        )
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", parsed.data.locationId)
        .gte("starts_at", prev.startIso)
        .lt("starts_at", prev.endIso);
      if (error) await throwDbError(error);
      if (!source?.length) throw new ActionError(t("nothingToCopy"));
      const week = 7 * 24 * 3600 * 1000;
      let copied = 0;
      for (const s of source) {
        const { error: insertError } = await supabase.from("shifts").insert({
          organisation_id: ws.organisation.id,
          ...s,
          starts_at: new Date(new Date(s.starts_at).getTime() + week).toISOString(),
          ends_at: new Date(new Date(s.ends_at).getTime() + week).toISOString(),
        });
        // A shift that would clash with one already on this week is skipped.
        if (!insertError) copied++;
      }
      return { message: t("copied", { copied, skipped: source.length - copied }) };
    },
  );
}

const idSchema = z.object({ id: z.uuid() });

export async function claimShift(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const parsed = idSchema.safeParse({ id: fd.get("shiftId") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase
      .from("shift_claims")
      .insert({ organisation_id: ws.organisation.id, shift_id: parsed.data.id });
    if (error && error.code !== "23505") await throwDbError(error);
    return { message: t("claimed") };
  });
}

const decisionSchema = z.object({ id: z.uuid(), decision: z.enum(["approved", "declined"]) });

export async function decideClaim(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = decisionSchema.safeParse({
        id: fd.get("claimId"),
        decision: fd.get("decision"),
      });
      if (!parsed.success) return invalidInput();
      const { data, error } = await supabase
        .from("shift_claims")
        .update({ status: parsed.data.decision })
        .eq("id", parsed.data.id)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      return {
        message: parsed.data.decision === "approved" ? t("claimApproved") : t("claimDeclined"),
      };
    },
  );
}

const leaveSchema = z.object({
  typeId: z.uuid(),
  startsOn: z.string().regex(DATE),
  endsOn: z.string().regex(DATE),
  note: z.string().trim().max(300).default(""),
});

export async function requestLeave(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const parsed = leaveSchema.safeParse(Object.fromEntries(fd));
    if (!parsed.success) throw new ActionError(t("errors.leave"));
    const d = parsed.data;
    if (d.endsOn < d.startsOn) throw new ActionError(t("errors.leaveDates"));
    const { error } = await supabase.from("leave_requests").insert({
      organisation_id: ws.organisation.id,
      leave_type_id: d.typeId,
      starts_on: d.startsOn,
      ends_on: d.endsOn,
      note: d.note || null,
    });
    if (error) await throwDbError(error);
    return { message: t("leaveRequested") };
  });
}

export async function cancelLeave(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const parsed = idSchema.safeParse({ id: fd.get("leaveId") });
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase
      .from("leave_requests")
      .update({ status: "cancelled" })
      .eq("id", parsed.data.id)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("leaveCancelled") };
  });
}

export async function decideLeave(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = decisionSchema.safeParse({
        id: fd.get("leaveId"),
        decision: fd.get("decision"),
      });
      const note = z
        .string()
        .trim()
        .max(300)
        .safeParse(fd.get("decisionNote") ?? "");
      if (!parsed.success || !note.success) return invalidInput();
      const { data, error } = await supabase
        .from("leave_requests")
        .update({ status: parsed.data.decision, decision_note: note.data || null })
        .eq("id", parsed.data.id)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      return {
        message: parsed.data.decision === "approved" ? t("leaveApproved") : t("leaveDeclined"),
      };
    },
  );
}

const availabilitySchema = z
  .object({
    weekday: z.coerce.number().int().min(1).max(7),
    allDay: z.boolean(),
    start: z.preprocess(blank, z.string().regex(TIME).nullable()),
    end: z.preprocess(blank, z.string().regex(TIME).nullable()),
    note: z.string().trim().max(120).default(""),
    from: z.preprocess(blank, z.string().regex(DATE).nullable()),
    to: z.preprocess(blank, z.string().regex(DATE).nullable()),
  })
  .refine((d) => d.allDay || (d.start && d.end && d.end > d.start))
  .refine((d) => !d.from || !d.to || d.to >= d.from);

export async function addAvailability(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const parsed = availabilitySchema.safeParse({
      weekday: fd.get("weekday"),
      allDay: fd.get("allDay") === "on",
      start: fd.get("start"),
      end: fd.get("end"),
      note: fd.get("note") ?? "",
      from: fd.get("from"),
      to: fd.get("to"),
    });
    if (!parsed.success) throw new ActionError(t("errors.availability"));
    const d = parsed.data;
    const { data, error } = await supabase
      .from("availability")
      .insert({
        organisation_id: ws.organisation.id,
        weekday: d.weekday,
        start_time: d.allDay ? null : d.start,
        end_time: d.allDay ? null : d.end,
        note: d.note || null,
        starts_on: d.from,
        ends_on: d.to,
      })
      .select("status")
      .single();
    if (error) await throwDbError(error);
    return {
      message: t(data?.status === "pending" ? "availabilitySent" : "availabilitySaved"),
    };
  });
}

export async function removeAvailability(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "rota" }, async ({ ws, supabase, t }) => {
    const parsed = idSchema.safeParse({ id: fd.get("availabilityId") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase
      .from("availability")
      .delete()
      .eq("id", parsed.data.id)
      .eq("organisation_id", ws.organisation.id);
    if (error) await throwDbError(error);
    return { message: t("availabilityRemoved") };
  });
}

const availabilityDecisionSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(200),
  approve: z.boolean(),
  note: z.string().trim().max(200).default(""),
});

/** Approves or declines one or more pending availability entries (rota managers). */
export async function decideAvailability(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ supabase, t }) => {
      const parsed = availabilityDecisionSchema.safeParse({
        ids: fd.getAll("availabilityId"),
        approve: fd.get("decision") === "approve",
        note: fd.get("note") ?? "",
      });
      if (!parsed.success) throw new ActionError(t("errors.chooseAvailability"));
      const { data, error } = await supabase.rpc("decide_availability", {
        p_ids: parsed.data.ids,
        p_approve: parsed.data.approve,
        p_note: parsed.data.note || null,
      });
      if (error) await throwDbError(error);
      return {
        message: t(parsed.data.approve ? "availabilityApproved" : "availabilityDeclined", {
          n: data ?? 0,
        }),
      };
    },
  );
}

/** Records a signed 48-hour opt-out and contracted hours for one person. */
export async function saveRotaPerson(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "rota", permissions: ["rota.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          membershipId: z.uuid(),
          optOut: z.boolean(),
          signedOn: z.preprocess(blank, z.string().regex(DATE).nullable()),
          contractedHours: z.preprocess(blank, z.coerce.number().min(0).max(80).nullable()),
          leaveDays: z.preprocess(blank, z.coerce.number().min(0).max(60).nullable()),
        })
        .safeParse({
          membershipId: fd.get("membershipId"),
          optOut: fd.get("optOut") === "on",
          signedOn: fd.get("signedOn"),
          contractedHours: fd.get("contractedHours"),
          leaveDays: fd.get("leaveDays"),
        });
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const values = {
        wtr_opt_out: d.optOut,
        opt_out_signed_on: d.optOut ? d.signedOn : null,
        contracted_hours: d.contractedHours,
        leave_days: d.leaveDays,
      };
      const { data: existing } = await supabase
        .from("rota_people")
        .select("membership_id")
        .eq("membership_id", d.membershipId)
        .maybeSingle();
      const { error } = existing
        ? await supabase.from("rota_people").update(values).eq("membership_id", d.membershipId)
        : await supabase.from("rota_people").insert({
            membership_id: d.membershipId,
            organisation_id: ws.organisation.id,
            ...values,
          });
      if (error) await throwDbError(error);
      return { message: t("personSaved") };
    },
  );
}
