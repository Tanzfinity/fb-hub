"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type ActionContext,
} from "@/core/server-action";
import { can } from "@/core/tenancy";
import { addDays } from "@/core/time";
import { checkRota, eachDay, gate, readRules, type CheckShift, type Issue } from "./checks";
import { publishedMessage } from "./published";
import { londonParts, REFERENCE_WEEKS } from "./working-time";
import { weekBounds, weekDays } from "./week";
import { loadBlackouts } from "./calendar";
import { visitorsAway, worksBeyond } from "./visitors-away";
import { listTeam } from "@/core/people";
import { fetchAll, fetchAllInWindows } from "@/lib/supabase/fetch-all";
import { loaded } from "@/lib/supabase/loaded";

/**
 * Reviews and saves a set of draft rota changes from the board. The server
 * reloads the rota, applies the changes in memory and runs every check again
 * (the browser's view is never trusted). Saving then goes through
 * public.apply_rota_changes in one transaction, under the manager's own RLS,
 * and records any override with its reason.
 */

const uuid = z.uuid();
const iso = z.iso.datetime({ offset: true });
const date = z.iso.date();
const fields = {
  membership_id: uuid.nullable(),
  department_id: uuid.nullable(),
  starts_at: iso,
  ends_at: iso,
  break_minutes: z.number().int().min(0).max(240),
  break_start: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .nullable(),
  role_label: z.string().trim().max(60).nullable(),
  notes: z.string().trim().max(500).nullable(),
  is_training: z.boolean(),
  required_skill_id: uuid.nullable(),
};
const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("update"), id: uuid, ...fields }),
  z.object({
    op: z.literal("insert"),
    ref: z.string().regex(/^new-[\w-]{1,40}$/),
    location_id: uuid,
    ...fields,
  }),
  z.object({ op: z.literal("cancel"), id: uuid }),
  z.object({ op: z.literal("day_off"), membership_id: uuid, day: date, off: z.boolean() }),
  z.object({
    op: z.literal("leave"),
    membership_id: uuid,
    type_id: uuid,
    starts_on: date,
    ends_on: date,
  }),
]);
const schema = z.object({
  orgSlug: z.string(),
  locationId: uuid,
  week: date,
  changes: z.array(opSchema).min(1).max(500),
  reasons: z.record(z.string(), z.string().trim().max(300)).default({}),
  confirmed: z.boolean().default(false),
  save: z.boolean(),
});

export type BoardReview = {
  issues: Issue[];
  canOverride: boolean;
  publishedTouched: number;
  /** Somebody checked also works at a property whose shifts the manager does not see. */
  elsewhere: boolean;
  /** Set when saving stopped because something needs the manager's attention. */
  stopped?: "blocked" | "reasons" | "confirm";
  saved?: number;
};

const MANAGE = {
  namespace: "rota",
  module: "rota" as const,
  permissions: ["rota.manage" as const],
};

type Change = z.infer<typeof opSchema>;

/**
 * Reloads the week, applies `changes` in memory and runs the checks. With
 * `whole`, every shift, person and day of the week is checked (publishing).
 */
async function buildReview(
  { ws, supabase, t }: ActionContext,
  d: { locationId: string; week: string; changes: Change[]; whole?: boolean },
) {
  const org = ws.organisation.id;
  const { startIso, endIso } = weekBounds(d.week);
  const days = weekDays(d.week);
  const historyStart = weekBounds(addDays(d.week, -7 * (REFERENCE_WEEKS - 1))).startIso;
  // Every change must be for this property and week (leave and days off by date).
  for (const c of d.changes) {
    if (c.op === "insert" || c.op === "update") {
      if (c.ends_at <= c.starts_at) throw new ActionError(t("errors.shift"));
      if (Date.parse(c.ends_at) - Date.parse(c.starts_at) > 16 * 3600e3)
        throw new ActionError(t("board.errors.tooLong"));
      if (c.op === "insert" && c.location_id !== d.locationId) await invalidInput();
      const at = Date.parse(c.starts_at);
      if (at < Date.parse(startIso) || at >= Date.parse(endIso)) await invalidInput();
    }
    if (c.op === "leave" && c.ends_on < c.starts_on) throw new ActionError(t("quick.errors.dates"));
  }

  const [
    shiftsRes,
    leaveRes,
    availRes,
    offRes,
    peopleRes,
    skillsRes,
    reqRes,
    settingsRes,
    bandsRes,
    away,
    team,
  ] = await Promise.all([
    fetchAllInWindows(historyStart, endIso, 4, (a, b, from, to) =>
      supabase
        .from("shifts")
        .select(
          "id, location_id, membership_id, department_id, starts_at, ends_at, break_minutes, role_label, is_training, required_skill_id, status",
        )
        .eq("organisation_id", org)
        .gte("starts_at", a)
        .lt("starts_at", b)
        .order("starts_at")
        .order("id")
        .range(from, to),
    ),
    loaded(
      supabase
        .from("leave_requests")
        .select("membership_id, starts_on, ends_on")
        .eq("organisation_id", org)
        .eq("status", "approved")
        .lte("starts_on", addDays(d.week, 7))
        .gte("ends_on", addDays(d.week, -1)),
    ),
    // Rules in force around this week (as candidateContext reads them).
    loaded(
      fetchAll((a, b) =>
        supabase
          .from("availability")
          .select("membership_id, weekday, start_time, end_time, starts_on, ends_on")
          .eq("organisation_id", org)
          .eq("status", "approved")
          .or(`starts_on.is.null,starts_on.lte.${addDays(d.week, 7)}`)
          .or(`ends_on.is.null,ends_on.gte.${addDays(d.week, -1)}`)
          .order("membership_id")
          .order("id")
          .range(a, b),
      ),
    ),
    loaded(
      supabase
        .from("rota_days_off")
        .select("membership_id, day")
        .eq("organisation_id", org)
        .gte("day", d.week)
        .lte("day", addDays(d.week, 6)),
    ),
    loaded(
      supabase
        .from("rota_people")
        .select("membership_id, wtr_opt_out, contracted_hours")
        .eq("organisation_id", org),
    ),
    loaded(
      fetchAll((a, b) =>
        supabase
          .from("staff_skills")
          .select("membership_id, skill_id")
          .eq("organisation_id", org)
          .order("membership_id")
          .order("skill_id")
          .range(a, b),
      ),
    ),
    loaded(
      supabase
        .from("staffing_requirements")
        .select("id, weekday, start_time, end_time, headcount, department_id, role_label")
        .eq("organisation_id", org)
        .eq("location_id", d.locationId),
    ),
    loaded(
      supabase
        .from("rota_settings")
        .select("validation_rules")
        .eq("organisation_id", org)
        .maybeSingle(),
    ),
    // Under-16 / under-18 age bands only (never a date of birth).
    supabase.rpc("rota_young_workers", {
      p_org: org,
      p_from: d.week,
      p_to: addDays(d.week, 6),
    }),
    visitorsAway(ws, supabase, addDays(d.week, -1), addDays(d.week, 7)),
    listTeam(ws),
  ]);
  if (shiftsRes.error) await throwDbError(shiftsRes.error);
  // Fail closed: without the bands the young-worker rules cannot be checked.
  if (bandsRes.error) await throwDbError(bandsRes.error);
  // The same for days away: somebody from another property would look available.
  if (away.error) throw new ActionError(t("visitorsAwayFailed"));
  const all = shiftsRes.data ?? [];
  const inWeek = (s: { location_id: string; starts_at: string }) =>
    s.location_id === d.locationId && s.starts_at >= startIso && s.starts_at < endIso;
  const before = new Map(all.filter(inWeek).map((s) => [s.id, s]));

  // Apply the changes in memory.
  const after = new Map<string, CheckShift>(
    [...before.values()].map((s) => [
      s.id,
      {
        id: s.id,
        membershipId: s.membership_id,
        departmentId: s.department_id,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        breakMinutes: s.break_minutes,
        roleLabel: s.role_label,
        isTraining: s.is_training,
        requiredSkillId: s.required_skill_id,
      },
    ]),
  );
  const touchedShifts = new Set<string>();
  const touchedPeople = new Set<string>();
  const touchedDays = new Set<string>();
  const touch = (person: string | null, start: string) => {
    if (person) touchedPeople.add(person);
    touchedDays.add(londonParts(start).date);
  };
  const daysOff = new Set((offRes.data ?? []).map((x) => `${x.membership_id}|${x.day}`));
  const newLeave: { membershipId: string; startsOn: string; endsOn: string }[] = [];
  let publishedTouched = 0;
  for (const c of d.changes) {
    if (c.op === "update" || c.op === "cancel") {
      const old = before.get(c.id);
      if (!old) throw new ActionError(t("board.errors.stale"));
      touch(old.membership_id, old.starts_at);
      if (old.status === "published") publishedTouched++;
      if (c.op === "cancel") {
        after.delete(c.id);
        continue;
      }
    }
    if (c.op === "update" || c.op === "insert") {
      const id = c.op === "update" ? c.id : c.ref;
      after.set(id, {
        id,
        membershipId: c.membership_id,
        departmentId: c.department_id,
        startsAt: c.starts_at,
        endsAt: c.ends_at,
        breakMinutes: c.break_minutes,
        roleLabel: c.role_label,
        isTraining: c.is_training,
        requiredSkillId: c.required_skill_id,
      });
      touchedShifts.add(id);
      touch(c.membership_id, c.starts_at);
      if (c.membership_id) daysOff.delete(`${c.membership_id}|${londonParts(c.starts_at).date}`);
    }
    if (c.op === "day_off") {
      const k = `${c.membership_id}|${c.day}`;
      if (c.off) daysOff.add(k);
      else daysOff.delete(k);
      touchedPeople.add(c.membership_id);
    }
    if (c.op === "leave") {
      newLeave.push({ membershipId: c.membership_id, startsOn: c.starts_on, endsOn: c.ends_on });
      for (const day of eachDay(c.starts_on, c.ends_on))
        daysOff.delete(`${c.membership_id}|${day}`);
      touchedPeople.add(c.membership_id);
    }
  }
  if (d.whole)
    for (const s of after.values()) {
      touchedShifts.add(s.id);
      touch(s.membershipId, s.startsAt);
    }
  // Shifts of someone who now has leave, or a new day off, are re-checked too.
  for (const s of after.values())
    if (s.membershipId && touchedPeople.has(s.membershipId)) touchedShifts.add(s.id);

  const settings = peopleRes.data ?? [];
  const skills = new Map<string, Set<string>>();
  for (const x of skillsRes.data ?? [])
    skills.set(x.membership_id, (skills.get(x.membership_id) ?? new Set()).add(x.skill_id));
  const leave = [...(leaveRes.data ?? []), ...away.days].map((l) => ({
    membershipId: l.membership_id,
    startsOn: l.starts_on,
    endsOn: l.ends_on,
  }));
  // Blackout dates only matter when leave is being added.
  const blackouts = newLeave.length
    ? await loadBlackouts(
        supabase,
        org,
        d.locationId,
        newLeave.reduce((m, l) => (l.startsOn < m ? l.startsOn : m), newLeave[0].startsOn),
        newLeave.reduce((m, l) => (l.endsOn > m ? l.endsOn : m), newLeave[0].endsOn),
      )
    : [];
  const issues = checkRota({
    rules: readRules(settingsRes.data?.validation_rules),
    weekStartIso: startIso,
    weekEndIso: endIso,
    days,
    shifts: [...after.values()],
    otherShifts: all
      .filter((s) => s.membership_id && !before.has(s.id))
      .map((s) => ({
        id: s.id,
        membershipId: s.membership_id!,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        breakMinutes: s.break_minutes,
      })),
    touchedShifts,
    touchedPeople,
    touchedDays,
    youngBands: (bandsRes.data ?? []).map((b) => ({
      membershipId: b.membership_id,
      band: b.band as "u16" | "u18",
      fromDate: b.from_date,
      toDate: b.to_date,
    })),
    leave: [...leave, ...newLeave],
    newLeave,
    unavailable: [...(availRes.data ?? []), ...away.unavailable].map((a) => ({
      membershipId: a.membership_id,
      weekday: a.weekday,
      startTime: a.start_time,
      endTime: a.end_time,
      startsOn: a.starts_on,
      endsOn: a.ends_on,
    })),
    daysOff,
    optedOut: new Set(settings.filter((p) => p.wtr_opt_out).map((p) => p.membership_id)),
    contracted: new Map(settings.map((p) => [p.membership_id, p.contracted_hours])),
    skills,
    requirements: (reqRes.data ?? []).map((r) => ({
      id: r.id,
      weekday: r.weekday,
      startTime: r.start_time,
      endTime: r.end_time,
      headcount: r.headcount,
      departmentId: r.department_id,
      roleLabel: r.role_label,
    })),
    blackouts,
  });

  const elsewhere = team.some(
    (m) => touchedPeople.has(m.membershipId) && worksBeyond(ws, m.locationIds),
  );
  return { issues, publishedTouched, before, elsewhere, canOverride: can(ws, "rota.override") };
}

export async function reviewRotaChanges(input: z.input<typeof schema>): Promise<ActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  const d = parsed.data;
  // No page refresh in the response: it would re-render the whole workspace before the
  // dialog could answer ("Checking the rota…", then a slow save). The board refreshes
  // itself in the background once the save has answered (rota-board.tsx).
  return runAction({ orgSlug: d.orgSlug }, { ...MANAGE, revalidate: false }, async (ctx) => {
    const { ws, supabase, t } = ctx;
    const org = ws.organisation.id;
    const { issues, publishedTouched, before, elsewhere, canOverride } = await buildReview(ctx, d);
    const review: BoardReview = { issues, canOverride, publishedTouched, elsewhere };
    if (!d.save) return { message: "", data: review };

    const g = gate(issues, d.reasons, canOverride);
    if (g.blocked.length)
      return {
        status: "error",
        message: t("board.blocked"),
        data: { ...review, stopped: "blocked" },
      };
    if (!g.ok)
      return {
        status: "error",
        message: t("board.needReasons"),
        data: { ...review, stopped: "reasons" },
      };
    if (publishedTouched && !d.confirmed)
      return { status: "error", message: "", data: { ...review, stopped: "confirm" } };

    const ops = d.changes.map((c) => {
      if (c.op !== "insert") return c;
      const { ref: _ref, ...rest } = c;
      void _ref;
      return rest;
    });
    const { data: applied, error } = await supabase.rpc("apply_rota_changes", {
      p_org: org,
      p_ops: ops,
    });
    if (error) await throwDbError(error);
    // New shifts' ids, in the order of the changes, to attach overrides to them.
    const ids = ((applied as { ids?: (string | null)[] } | null)?.ids ?? []) as (string | null)[];
    const realId = new Map<string, string>();
    d.changes.forEach((c, i) => {
      if (c.op === "insert" && ids[i]) realId.set(c.ref, ids[i]!);
    });
    if (g.needReason.length) {
      const { error: e } = await supabase.from("rota_overrides").insert(
        g.needReason.map((i) => ({
          organisation_id: org,
          location_id: d.locationId,
          shift_id: i.shiftId
            ? (realId.get(i.shiftId) ?? (before.has(i.shiftId) ? i.shiftId : null))
            : null,
          membership_id: i.membershipId,
          shift_date: i.date,
          rule: i.rule,
          detail:
            [i.value, i.detail].filter((x) => x !== undefined && x !== null).join(" ") || null,
          reason: d.reasons[i.key]!.trim(),
          context: "save",
        })),
      );
      if (e) await throwDbError(e);
    }
    return {
      message: t("board.saved", { n: d.changes.length }),
      data: { ...review, saved: d.changes.length },
    };
  });
}

const weekSchema = z.object({
  orgSlug: z.string(),
  locationId: uuid,
  week: date,
  reasons: z.record(z.string(), z.string().trim().max(300)).default({}),
  confirmed: z.boolean().default(false),
});

/**
 * Publishes the week after checking all of it: blocking problems stop it, and
 * problems that need an override need a reason unless one was already recorded
 * for the same check and shift. Without `confirmed`, it only returns the review.
 */
export async function publishRotaWeek(input: z.input<typeof weekSchema>): Promise<ActionResult> {
  const parsed = weekSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() };
  const d = parsed.data;
  // No page refresh in the response (see reviewRotaChanges); the board refreshes after.
  return runAction({ orgSlug: d.orgSlug }, { ...MANAGE, revalidate: false }, async (ctx) => {
    const { ws, supabase, t } = ctx;
    const org = ws.organisation.id;
    const [{ issues: all, elsewhere, canOverride }, prior] = await Promise.all([
      buildReview(ctx, { locationId: d.locationId, week: d.week, changes: [], whole: true }),
      // Which checks already have a reason, in every department (never the reason itself).
      loaded(
        supabase.rpc("rota_overridden_checks", {
          p_org: org,
          p_location: d.locationId,
          p_from: d.week,
          p_to: addDays(d.week, 6),
        }),
      ),
    ]);
    const done = new Set(
      (prior.data ?? []).map((o) =>
        [o.rule, o.shift_id ?? "", o.membership_id ?? "", o.shift_date ?? ""].join("|"),
      ),
    );
    const issues = all.filter(
      (i) =>
        i.level !== "override" ||
        !done.has([i.rule, i.shiftId ?? "", i.membershipId ?? "", i.date ?? ""].join("|")),
    );
    const review: BoardReview = { issues, canOverride, publishedTouched: 0, elsewhere };
    if (!d.confirmed) return { message: "", data: review };
    const g = gate(issues, d.reasons, canOverride);
    if (g.blocked.length)
      return {
        status: "error",
        message: t("board.blocked"),
        data: { ...review, stopped: "blocked" },
      };
    if (!g.ok)
      return {
        status: "error",
        message: t("board.needReasons"),
        data: { ...review, stopped: "reasons" },
      };
    if (g.needReason.length) {
      const { error } = await supabase.from("rota_overrides").insert(
        g.needReason.map((i) => ({
          organisation_id: org,
          location_id: d.locationId,
          shift_id: i.shiftId,
          membership_id: i.membershipId,
          shift_date: i.date,
          rule: i.rule,
          detail:
            [i.value, i.detail].filter((x) => x !== undefined && x !== null).join(" ") || null,
          reason: d.reasons[i.key]!.trim(),
          context: "publish",
        })),
      );
      if (error) await throwDbError(error);
    }
    const { data, error } = await supabase.rpc("publish_rota_week", {
      p_organisation_id: org,
      p_location_id: d.locationId,
      p_week_start: d.week,
    });
    if (error) await throwDbError(error);
    const tc = await getTranslations("common");
    return { message: publishedMessage(t, data, tc("formerColleague")), data: review };
  });
}

/** Undoes every unpublished edit to the week (after the manager confirms). */
export async function revertRotaWeek(input: { orgSlug: string; locationId: string; week: string }) {
  const parsed = weekSchema.pick({ orgSlug: true, locationId: true, week: true }).safeParse(input);
  if (!parsed.success) return { status: "error", message: "", at: Date.now() } as ActionResult;
  const d = parsed.data;
  return runAction({ orgSlug: d.orgSlug }, MANAGE, async ({ ws, supabase, t }) => {
    const { data, error } = await supabase.rpc("revert_rota_week", {
      p_organisation_id: ws.organisation.id,
      p_location_id: d.locationId,
      p_week_start: d.week,
    });
    if (error) await throwDbError(error);
    const r = (data ?? {}) as { reverted?: number; drafts?: number; restored?: number };
    return {
      message: t("board.reverted", {
        changed: r.reverted ?? 0,
        drafts: r.drafts ?? 0,
        restored: r.restored ?? 0,
      }),
    };
  });
}
