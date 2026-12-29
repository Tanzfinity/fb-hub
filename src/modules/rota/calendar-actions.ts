"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { poundsToPence } from "@/core/money";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { addDays } from "@/core/time";
import { coversWholeProperty } from "./scope";
import { loaded } from "@/lib/supabase/loaded";

/**
 * The rota planning calendar for a property: opening hours, time bands, events
 * and blackout dates, weekly budgets, the demand forecast, comments and week
 * locks. Every write runs under the person's RLS (rota managers at that
 * property; opening hours, time bands and events need whoever plans the whole
 * property; locking also needs rota.lock).
 */

const MANAGE = {
  namespace: "rota",
  module: "rota" as const,
  permissions: ["rota.manage" as const],
};
const LOCK = { ...MANAGE, permissions: ["rota.manage" as const, "rota.lock" as const] };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const blank = (v: FormDataEntryValue | null) =>
  v === null || String(v).trim() === "" ? null : String(v).trim();
const isMonday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1;

// Opening hours ------------------------------------------------------------------

export async function saveOpeningHours(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const locationId = z.uuid().safeParse(fd.get("locationId"));
    if (!locationId.success) return invalidInput();
    // These settings are for every department; the database refuses anyone else.
    if (!coversWholeProperty(ws, locationId.data))
      throw new ActionError(t("departmentLimits.settings"));
    const rows = [];
    for (let weekday = 1; weekday <= 7; weekday++) {
      const closed = fd.get(`closed_${weekday}`) === "on";
      const opens = blank(fd.get(`opens_${weekday}`));
      const closes = blank(fd.get(`closes_${weekday}`));
      if (!closed && !opens && !closes) continue;
      if (!closed && (!opens || !closes || !TIME.test(opens) || !TIME.test(closes)))
        throw new ActionError(t("calendar.errors.hours"));
      rows.push({
        organisation_id: ws.organisation.id,
        location_id: locationId.data,
        weekday,
        closed,
        opens_at: closed ? null : opens,
        closes_at: closed ? null : closes,
      });
    }
    const { error: delError } = await supabase
      .from("rota_opening_hours")
      .delete()
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId.data);
    if (delError) await throwDbError(delError);
    if (rows.length) {
      const { error } = await supabase.from("rota_opening_hours").insert(rows);
      if (error) await throwDbError(error);
    }
    return { message: t("calendar.hoursSaved") };
  });
}

// Time bands ---------------------------------------------------------------------

export async function addTimeBand(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        locationId: z.uuid(),
        name: z.string().trim().min(1).max(40),
        startsAt: z.string().regex(TIME),
        endsAt: z.string().regex(TIME),
      })
      .safeParse({
        locationId: fd.get("locationId"),
        name: fd.get("name"),
        startsAt: fd.get("startsAt"),
        endsAt: fd.get("endsAt"),
      });
    if (!parsed.success || parsed.data.startsAt === parsed.data.endsAt) return invalidInput();
    if (!coversWholeProperty(ws, parsed.data.locationId))
      throw new ActionError(t("departmentLimits.settings"));
    const { error } = await supabase.from("rota_time_bands").insert({
      organisation_id: ws.organisation.id,
      location_id: parsed.data.locationId,
      name: parsed.data.name,
      starts_at: parsed.data.startsAt,
      ends_at: parsed.data.endsAt,
    });
    if (error) await throwDbError(error);
    return { message: t("calendar.bandAdded") };
  });
}

export async function deleteTimeBand(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("bandId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("rota_time_bands")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) throw new ActionError(t("departmentLimits.settings"));
    return { message: t("calendar.bandDeleted") };
  });
}

// Events and blackout dates ------------------------------------------------------

export async function addRotaEvent(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        locationId: z.uuid(),
        kind: z.enum(["event", "blackout"]),
        name: z.string().trim().min(1).max(80),
        startsOn: z.string().regex(DATE),
        endsOn: z.string().regex(DATE),
        note: z.string().trim().max(300).nullable(),
      })
      .safeParse({
        locationId: fd.get("locationId"),
        kind: fd.get("kind"),
        name: fd.get("name"),
        startsOn: fd.get("startsOn"),
        endsOn: blank(fd.get("endsOn")) ?? fd.get("startsOn"),
        note: blank(fd.get("note")),
      });
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    if (!coversWholeProperty(ws, d.locationId))
      throw new ActionError(t("departmentLimits.settings"));
    if (d.endsOn < d.startsOn || d.endsOn > addDays(d.startsOn, 366))
      throw new ActionError(t("calendar.errors.dates"));
    const { error } = await supabase.from("rota_events").insert({
      organisation_id: ws.organisation.id,
      location_id: d.locationId,
      kind: d.kind,
      name: d.name,
      starts_on: d.startsOn,
      ends_on: d.endsOn,
      note: d.note,
    });
    if (error) await throwDbError(error);
    return {
      message: d.kind === "blackout" ? t("calendar.blackoutAdded") : t("calendar.eventAdded"),
    };
  });
}

export async function deleteRotaEvent(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("eventId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("rota_events")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) throw new ActionError(t("departmentLimits.settings"));
    return { message: t("calendar.eventDeleted") };
  });
}

// Budget and forecast for a week -------------------------------------------------

export async function saveWeekPlan(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const base = z
      .object({ locationId: z.uuid(), week: z.string().regex(DATE).refine(isMonday) })
      .safeParse({ locationId: fd.get("locationId"), week: fd.get("week") });
    if (!base.success) return invalidInput();
    const { locationId, week } = base.data;
    // Budgets and the forecast are for the whole property; the database refuses anyone else.
    if (!coversWholeProperty(ws, locationId)) throw new ActionError(t("departmentLimits.weekPlan"));
    const org = ws.organisation.id;
    const num = (v: string | null, max: number) => {
      if (v === null) return null;
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > max)
        throw new ActionError(t("calendar.errors.number"));
      return n;
    };
    const hours = num(blank(fd.get("hoursBudget")), 99999);
    const costRaw = blank(fd.get("costBudget"));
    const cost = costRaw === null ? null : poundsToPence(costRaw);
    if (costRaw !== null && cost === null) throw new ActionError(t("calendar.errors.number"));
    // Replaced as a whole (no update rights on the key columns).
    const { error: delBudget } = await supabase
      .from("rota_budgets")
      .delete()
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .eq("week_start", week);
    if (delBudget) await throwDbError(delBudget);
    if (hours !== null || cost !== null) {
      const { error } = await supabase.from("rota_budgets").insert({
        organisation_id: org,
        location_id: locationId,
        week_start: week,
        hours_budget: hours === null ? null : Math.round(hours * 100) / 100,
        cost_budget_pence: cost,
      });
      if (error) await throwDbError(error);
    }

    const rows = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(week, i);
      const covers = num(blank(fd.get(`covers_${day}`)), 100000);
      const salesRaw = blank(fd.get(`sales_${day}`));
      const sales = salesRaw === null ? null : poundsToPence(salesRaw);
      if (salesRaw !== null && sales === null) throw new ActionError(t("calendar.errors.number"));
      const note = blank(fd.get(`note_${day}`));
      if (note && note.length > 200) throw new ActionError(t("calendar.errors.note"));
      // Guests per meal (optional). Sent only when typed in, so a database without the
      // columns still saves the rest of the plan.
      const meals: Record<string, number> = {};
      for (const meal of ["breakfast", "lunch", "dinner"] as const) {
        const v = num(blank(fd.get(`${meal}_${day}`)), 100000);
        if (v !== null) meals[`${meal}_covers`] = Math.round(v);
      }
      if (covers !== null || sales !== null || note || Object.keys(meals).length)
        rows.push({
          organisation_id: org,
          location_id: locationId,
          day,
          covers: covers === null ? null : Math.round(covers),
          sales_pence: sales,
          note,
          ...meals,
        });
    }
    const { error: delForecast } = await supabase
      .from("rota_forecasts")
      .delete()
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .gte("day", week)
      .lte("day", addDays(week, 6));
    if (delForecast) await throwDbError(delForecast);
    if (rows.length) {
      const { error } = await supabase.from("rota_forecasts").insert(rows);
      if (error) await throwDbError(error);
    }
    return { message: t("calendar.planSaved") };
  });
}

/** Covers one hour of staff time serves (organisation-wide), for suggested hours. */
export async function saveCoversPerHour(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { ...MANAGE, permissions: ["rota.manage", "locations.access_all"] },
    async ({ ws, supabase, t }) => {
      const raw = blank(fd.get("coversPerHour"));
      const value = raw === null ? null : Number(raw);
      if (value !== null && (!Number.isFinite(value) || value <= 0 || value > 1000))
        return invalidInput();
      const { data: existing } = await loaded(
        supabase
          .from("rota_settings")
          .select("organisation_id")
          .eq("organisation_id", ws.organisation.id)
          .maybeSingle(),
      );
      const { error } = existing
        ? await supabase
            .from("rota_settings")
            .update({ covers_per_labour_hour: value })
            .eq("organisation_id", ws.organisation.id)
        : await supabase
            .from("rota_settings")
            .insert({ organisation_id: ws.organisation.id, covers_per_labour_hour: value });
      if (error) await throwDbError(error);
      return { message: t("calendar.ratioSaved") };
    },
  );
}

// Comments -----------------------------------------------------------------------

export async function addRotaComment(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        locationId: z.uuid(),
        day: z.string().regex(DATE),
        membershipId: z.uuid().nullable(),
        body: z.string().trim().min(1).max(500),
      })
      .safeParse({
        locationId: fd.get("locationId"),
        day: fd.get("day"),
        membershipId: blank(fd.get("membershipId")),
        body: fd.get("body"),
      });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.from("rota_comments").insert({
      organisation_id: ws.organisation.id,
      location_id: parsed.data.locationId,
      day: parsed.data.day,
      membership_id: parsed.data.membershipId,
      body: parsed.data.body,
    });
    if (error) await throwDbError(error);
    return { message: t("calendar.commentAdded") };
  });
}

export async function deleteRotaComment(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("commentId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("rota_comments")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) throw new ActionError(t("calendar.errors.notYourComment"));
    return { message: t("calendar.commentDeleted") };
  });
}

// Locking a week -----------------------------------------------------------------

const weekSchema = z.object({
  orgSlug: z.string(),
  locationId: z.uuid(),
  week: z.string().regex(DATE).refine(isMonday),
  lock: z.boolean(),
});

/** Locks or unlocks a week (needs rota.lock). Locked weeks cannot be changed. */
export async function setWeekLock(input: z.input<typeof weekSchema>): Promise<ActionResult> {
  const parsed = weekSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  const { orgSlug, locationId, week, lock } = parsed.data;
  return runAction({ orgSlug }, LOCK, async ({ ws, supabase, t }) => {
    const { error } = lock
      ? await supabase.from("rota_week_locks").insert({
          organisation_id: ws.organisation.id,
          location_id: locationId,
          week_start: week,
        })
      : await supabase
          .from("rota_week_locks")
          .delete()
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", locationId)
          .eq("week_start", week);
    if (error?.code === "23505") return { message: t("calendar.locked") };
    if (error) await throwDbError(error);
    return { message: lock ? t("calendar.locked") : t("calendar.unlocked") };
  });
}
