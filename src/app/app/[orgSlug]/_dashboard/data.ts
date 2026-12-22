import "server-only";
import { cache } from "react";
import type { PostgrestError } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { retryAfterTimeout } from "@/lib/supabase/retry";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";
import { listTeam } from "@/core/people";
import { addDays, londonLocalToIso, nowMs } from "@/core/time";
import { countApprovals } from "@/components/approvals/approvals";
import { getTodaysChecklists } from "@/components/overview/todays-checklists";
import { getFigures, type PmsDailyFigures } from "@/modules/pms/queries";
import type { FoodSafetyRow } from "@/modules/reporting/insights";
import { loadDailyCovers } from "@/modules/rota/calendar";
import { coversWholeProperty } from "@/modules/rota/scope";
import { gates, labourScoped } from "./gates";
import { toHealthAreas, type HealthArea } from "./health";
import { weekWindow, type CalEvent, type CalLeave, type EntryRow, type ShiftRow } from "./shape";

/**
 * Loaders for the overview cards. Each is request-cached (cards that share a read share one
 * query), checks its own module and permission before it queries, and never throws into the
 * page: a failed read comes back as `failed` so the card can say so instead of showing
 * nothing. All reads run as the signed-in person under RLS.
 */
export type Loaded<T> = { data: T; error: null } | { data: null; error: "hidden" | "failed" };

const HIDDEN = { data: null, error: "hidden" } as const;

function failed(what: string, error?: Pick<PostgrestError, "code" | "message"> | unknown) {
  const e = error as { code?: string; message?: string } | undefined;
  console.error(`dashboard ${what} failed`, e?.code ?? "", e?.message ?? "");
  return { data: null, error: "failed" } as const;
}

const ok = <T>(data: T) => ({ data, error: null }) as const;

/** Start (inclusive) and end (exclusive) of a London day, as ISO timestamps. */
function londonDayBounds(day: string): [string, string] {
  return [londonLocalToIso(`${day}T00:00`)!, londonLocalToIso(`${addDays(day, 1)}T00:00`)!];
}

/** The Monday of the week holding `day`. */
export function mondayOf(day: string): string {
  return addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
}

/** Hotel figures for today and the next six days (key figures and the rooms chart). */
export const loadPmsWindow = cache(
  async (
    ws: Workspace,
    scope: PropertyScope,
    today: string,
  ): Promise<Loaded<PmsDailyFigures[]>> => {
    if (!gates.pms(ws)) return HIDDEN;
    const days = weekWindow(today, "ahead");
    try {
      return ok(await getFigures(ws.organisation.id, scope.locationIds, days[0], days[6]));
    } catch (e) {
      return failed("pms figures", e);
    }
  },
);

/** Covers forecasts for today and the next six days (key figures and the covers chart). */
export const loadForecasts = cache(
  async (
    ws: Workspace,
    scope: PropertyScope,
    today: string,
  ): Promise<Loaded<{ location_id: string; day: string; covers: number | null }[]>> => {
    if (!gates.covers(ws)) return HIDDEN;
    if (scope.locationIds.length === 0) return ok([]);
    const days = weekWindow(today, "ahead");
    const supabase = await createClient();
    // Where the person runs one department, the covers come alone from rota_covers().
    const part = scope.locationIds.filter((id) => !coversWholeProperty(ws, id));
    if (part.length) {
      const res = await Promise.all(
        scope.locationIds.map(async (id) => {
          const r = await loadDailyCovers(supabase, ws, id, days[0], days[6]);
          return { id, ...r };
        }),
      );
      const bad = res.find((r) => r.error || !r.data);
      if (bad) return failed("forecasts", bad.error);
      return ok(
        res.flatMap((r) =>
          (r.data ?? []).map((f) => ({ location_id: r.id, day: f.day, covers: f.covers })),
        ),
      );
    }
    const { data, error } = await fetchAll<{
      location_id: string;
      day: string;
      covers: number | null;
    }>((from, to) =>
      supabase
        .from("rota_forecasts")
        .select("location_id, day, covers")
        .eq("organisation_id", ws.organisation.id)
        .in("location_id", scope.locationIds)
        .gte("day", days[0])
        .lte("day", days[6])
        .order("location_id")
        .order("day")
        .range(from, to),
    );
    return error || !data ? failed("forecasts", error) : ok(data);
  },
);

export type EventToday = {
  id: string;
  title: string;
  starts_at: string;
  event_type: string;
  guests: number;
  final_guests: number | null;
  status: string;
};

/** Events starting today (not cancelled) at the properties in scope. */
export const loadEventsToday = cache(
  async (ws: Workspace, scope: PropertyScope, today: string): Promise<Loaded<EventToday[]>> => {
    if (!gates.events(ws)) return HIDDEN;
    if (scope.locationIds.length === 0) return ok([]);
    const [from, to] = londonDayBounds(today);
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("ev_events")
      // The same read as before; the title and start time are for Today's Plan.
      .select("id, title, starts_at, event_type, guests, final_guests, status")
      .eq("organisation_id", ws.organisation.id)
      .in("location_id", scope.locationIds)
      .gte("starts_at", from)
      .lt("starts_at", to)
      .neq("status", "cancelled")
      .order("starts_at")
      .order("id")
      .limit(50);
    return error || !data ? failed("events today", error) : ok(data);
  },
);

export type ShiftsToday = {
  now: string;
  timeOn: boolean;
  shifts: ShiftRow[];
  entries: EntryRow[];
  openBreaks: ReadonlySet<string>;
  onLeave: ReadonlySet<string>;
};

/**
 * Today's published shifts at the properties in scope (as "Working today" reads them), with
 * the team's clocking when time & attendance is on and the viewer may see it, and who has
 * approved leave today.
 */
export const loadShiftsToday = cache(
  async (ws: Workspace, scope: PropertyScope, today: string): Promise<Loaded<ShiftsToday>> => {
    if (!gates.shifts(ws)) return HIDDEN;
    const now = new Date(nowMs()).toISOString();
    const timeOn = gates.clocking(ws);
    if (scope.locationIds.length === 0)
      return ok({
        now,
        timeOn,
        shifts: [],
        entries: [],
        openBreaks: new Set(),
        onLeave: new Set(),
      });
    const [from, to] = londonDayBounds(today);
    const since = new Date(Date.parse(from) - 24 * 3600 * 1000).toISOString();
    const org = ws.organisation.id;
    const supabase = await createClient();
    const none = Promise.resolve({ data: [] as never[], error: null });
    const [shifts, entries, breaks, leave] = await Promise.all([
      fetchAll<ShiftRow>((a, b) =>
        supabase
          .from("shifts")
          .select("id, membership_id, starts_at, ends_at")
          .eq("organisation_id", org)
          .in("location_id", scope.locationIds)
          .eq("status", "published")
          .lt("starts_at", to)
          .gt("ends_at", from)
          .order("starts_at")
          .order("id")
          .range(a, b),
      ),
      timeOn
        ? fetchAll<EntryRow>((a, b) =>
            supabase
              .from("time_entries")
              .select("id, shift_id, membership_id, clock_in_at, clock_out_at")
              .eq("organisation_id", org)
              .in("location_id", scope.locationIds)
              // Anyone on the clock today, including overnight shifts from yesterday evening.
              .gte("clock_in_at", since)
              .lt("clock_in_at", to)
              .or(`clock_out_at.is.null,clock_out_at.gt.${from}`)
              .order("clock_in_at")
              .order("id")
              .range(a, b),
          )
        : none,
      timeOn
        ? fetchAll<{ entry_id: string }>((a, b) =>
            supabase
              .from("time_breaks")
              .select("entry_id")
              .eq("organisation_id", org)
              .is("ended_at", null)
              .gte("started_at", since)
              .order("started_at")
              .order("id")
              .range(a, b),
          )
        : none,
      fetchAll<{ membership_id: string }>((a, b) =>
        supabase
          .from("leave_requests")
          .select("membership_id")
          .eq("organisation_id", org)
          .eq("status", "approved")
          .lte("starts_on", today)
          .gte("ends_on", today)
          .order("id")
          .range(a, b),
      ),
    ]);
    const error = shifts.error ?? entries.error ?? breaks.error ?? leave.error;
    if (error || !shifts.data) return failed("shifts today", error);
    return ok({
      now,
      timeOn,
      shifts: shifts.data,
      entries: entries.data ?? [],
      openBreaks: new Set((breaks.data ?? []).map((b) => b.entry_id)),
      onLeave: new Set((leave.data ?? []).map((l) => l.membership_id)),
    });
  },
);

/** One row of `todays_checklists` (the function returns all of these; nothing is re-read). */
export type ChecklistToday = {
  template_id: string;
  template_name: string;
  location_id: string;
  location_name: string;
  category: string;
  due_time: string | null;
  run_id: string | null;
  run_status: string | null;
  is_overdue: boolean;
  version_id: string;
};

/** Today's checklists at the properties in scope (shared with the food safety card). */
export const loadChecksToday = cache(
  async (ws: Workspace, scope: PropertyScope): Promise<Loaded<ChecklistToday[]>> => {
    if (!gates.checksToday(ws)) return HIDDEN;
    const { data, error } = await getTodaysChecklists(ws.organisation.id);
    if (error || !data) return failed("todays checklists", error);
    const ids = new Set(scope.locationIds);
    return ok(data.filter((r) => ids.has(r.location_id)));
  },
);

/** Decisions waiting (business-wide, the same number as the menu badge). */
export const loadApprovals = cache(async (ws: Workspace): Promise<Loaded<number>> => {
  if (!gates.approvals(ws)) return HIDDEN;
  const count = await countApprovals(ws);
  return count === null ? failed("approvals count") : ok(count);
});

/** Faults reported, assigned or waiting at the properties in scope. */
export const loadRepairsOpen = cache(
  async (ws: Workspace, scope: PropertyScope): Promise<Loaded<number>> => {
    if (!gates.repairs(ws)) return HIDDEN;
    if (scope.locationIds.length === 0) return ok(0);
    const supabase = await createClient();
    const { count, error } = await supabase
      .from("mt_jobs")
      .select("id", { count: "exact", head: true })
      .eq("organisation_id", ws.organisation.id)
      .eq("kind", "fault")
      .in("status", ["reported", "assigned", "waiting"])
      .in("location_id", scope.locationIds);
    return error || count === null ? failed("repairs", error) : ok(count);
  },
);

export type Labour =
  { kind: "chooseProperty" } | { kind: "shown"; pence: number; budgetPence: number | null };

/**
 * This week's rota labour estimate (hourly pay only, Monday to Sunday) and its budget, for
 * one property. Pay access after two-step sign-in, as the Weekly cost card.
 */
export const loadLabour = cache(
  async (ws: Workspace, scope: PropertyScope, today: string): Promise<Loaded<Labour>> => {
    if (!gates.labour(ws)) return HIDDEN;
    if (!labourScoped(scope)) return ok({ kind: "chooseProperty" });
    const monday = mondayOf(today);
    const location = scope.current!.id;
    const supabase = await createClient();
    const [cost, budget] = await Promise.all([
      supabase.rpc("labour_cost", {
        p_org: ws.organisation.id,
        p_location: location,
        p_from: monday,
        p_to: addDays(monday, 6),
      }),
      supabase
        .from("rota_budgets")
        .select("cost_budget_pence")
        .eq("organisation_id", ws.organisation.id)
        .eq("location_id", location)
        .eq("week_start", monday)
        .maybeSingle(),
    ]);
    if (cost.error || !cost.data) return failed("labour cost", cost.error);
    // A budget the person cannot read (RLS: rota.manage) reads as "No budget set".
    return ok({
      kind: "shown",
      pence: cost.data.reduce((n, r) => n + Number(r.cost_pence), 0),
      budgetPence: budget.data?.cost_budget_pence ?? null,
    });
  },
);

export type ChecksDay = { date: string; due: number; completed: number; on_time?: number };
export type ChecksWeek = {
  /** Per day, six days ago to today. */
  daily: ChecksDay[];
  /** True when the figures say "on time" (the dashboard checks function is in place). */
  onTime: boolean;
  /** Opening and closing checklists over the 7 days (only with on-time figures). */
  categories: Record<"opening" | "closing", { due: number; onTime: number }> | null;
  /** Every checklist over the 7 days (only with on-time figures). */
  total: { due: number; onTime: number } | null;
};

/**
 * Checklists per day over the last 7 days, from `dashboard_checks_week` (checks on time, by
 * category). Only that function is read: until it exists, or when it fails, the card shows
 * its warning rather than a different measure.
 */
export const loadChecksWeek = cache(
  async (ws: Workspace, scope: PropertyScope, today: string): Promise<Loaded<ChecksWeek>> => {
    if (!gates.checksWeek(ws)) return HIDDEN;
    const days = weekWindow(today, "back");
    const location = scope.mode === "one" ? (scope.current?.id ?? null) : null;
    if (scope.locationIds.length === 0)
      return ok({ daily: [], onTime: true, categories: null, total: null });
    const supabase = await createClient();
    const week = await supabase.rpc("dashboard_checks_week", {
      p_org: ws.organisation.id,
      p_location: location,
      p_from: days[0],
      p_to: days[6],
    });
    if (week.error || !week.data) return failed("checks week", week.error);
    const rows = week.data;
    const daily = days.map((date) => {
      const own = rows.filter((r) => r.day === date);
      const sum = (k: "due" | "completed" | "on_time") => own.reduce((n, r) => n + Number(r[k]), 0);
      return { date, due: sum("due"), completed: sum("completed"), on_time: sum("on_time") };
    });
    const cat = (c: string) => {
      const own = rows.filter((r) => r.category === c);
      return {
        due: own.reduce((n, r) => n + Number(r.due), 0),
        onTime: own.reduce((n, r) => n + Number(r.on_time), 0),
      };
    };
    return ok({
      daily,
      onTime: true,
      categories: { opening: cat("opening"), closing: cat("closing") },
      total: {
        due: daily.reduce((n, d) => n + d.due, 0),
        onTime: daily.reduce((n, d) => n + (d.on_time ?? 0), 0),
      },
    });
  },
);

/** Food safety records over the last 7 days, one row per property in scope. */
export const loadFoodSafetyWeek = cache(
  async (ws: Workspace, scope: PropertyScope, today: string): Promise<Loaded<FoodSafetyRow[]>> => {
    if (!gates.foodSafety(ws)) return HIDDEN;
    if (scope.locationIds.length === 0) return ok([]);
    const days = weekWindow(today, "back");
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("report_food_safety", {
      p_org: ws.organisation.id,
      p_from: days[0],
      p_to: days[6],
      p_location: scope.mode === "one" ? (scope.current?.id ?? null) : null,
    });
    if (error || !data) return failed("food safety report", error);
    const ids = new Set(scope.locationIds);
    return ok((data as unknown as FoodSafetyRow[]).filter((r) => ids.has(r.location_id)));
  },
);

/** Dishes (not sub-recipes, not archived) and how many have an approved allergen record. */
export const loadAllergenCounts = cache(
  async (ws: Workspace): Promise<Loaded<{ approved: number; total: number }>> => {
    if (!gates.allergens(ws)) return HIDDEN;
    const supabase = await createClient();
    const dishes = () =>
      supabase
        .from("allergen_recipes")
        .select("id", { count: "exact", head: true })
        .eq("organisation_id", ws.organisation.id)
        .eq("is_sub_recipe", false)
        .is("archived_at", null);
    const [total, approved] = await Promise.all([
      dishes(),
      dishes().not("approved_version_id", "is", null),
    ]);
    const error = total.error ?? approved.error;
    if (error || total.count === null || approved.count === null)
      return failed("allergen counts", error);
    return ok({ approved: approved.count, total: total.count });
  },
);

export type CalendarData = {
  events: Loaded<CalEvent[]>;
  leave: Loaded<CalLeave[]>;
};

/**
 * Events (not cancelled) and approved leave overlapping a month (YYYY-MM) at the properties
 * in scope. Leave shows what RLS returns: the person's own, and the team's for rota
 * managers. Someone with no assigned property counts for every property.
 */
export const loadCalendar = cache(
  async (ws: Workspace, scope: PropertyScope, month: string): Promise<CalendarData> => {
    const first = `${month}-01`;
    const last = addDays(`${addDays(first, 32).slice(0, 7)}-01`, -1);
    const [from] = londonDayBounds(first);
    const [, to] = londonDayBounds(last);
    const org = ws.organisation.id;
    const supabase = await createClient();
    const ids = new Set(scope.locationIds);

    const events = async (): Promise<Loaded<CalEvent[]>> => {
      if (!gates.events(ws)) return HIDDEN;
      if (ids.size === 0) return ok([]);
      const [rows, spaces] = await Promise.all([
        fetchAll<{
          id: string;
          title: string;
          starts_at: string;
          ends_at: string;
          guests: number;
          final_guests: number | null;
          space_id: string | null;
        }>((a, b) =>
          supabase
            .from("ev_events")
            .select("id, title, starts_at, ends_at, guests, final_guests, space_id")
            .eq("organisation_id", org)
            .in("location_id", scope.locationIds)
            .neq("status", "cancelled")
            .lt("starts_at", to)
            .gt("ends_at", from)
            .order("starts_at")
            .order("id")
            .range(a, b),
        ),
        fetchAll<{ id: string; name: string }>((a, b) =>
          supabase
            .from("ev_spaces")
            .select("id, name")
            .eq("organisation_id", org)
            .in("location_id", scope.locationIds)
            .order("id")
            .range(a, b),
        ),
      ]);
      if (rows.error || !rows.data) return failed("calendar events", rows.error);
      const space = new Map((spaces.data ?? []).map((s) => [s.id, s.name]));
      return ok(
        rows.data.map((e) => ({
          id: e.id,
          title: e.title,
          startsAt: e.starts_at,
          endsAt: e.ends_at,
          guests: e.final_guests ?? e.guests,
          space: e.space_id ? (space.get(e.space_id) ?? null) : null,
        })),
      );
    };

    const leave = async (): Promise<Loaded<CalLeave[]>> => {
      if (!gates.leave(ws)) return HIDDEN;
      const [rows, types, team] = await Promise.all([
        fetchAll<{
          id: string;
          membership_id: string;
          leave_type_id: string | null;
          starts_on: string;
          ends_on: string;
        }>((a, b) =>
          supabase
            .from("leave_requests")
            .select("id, membership_id, leave_type_id, starts_on, ends_on")
            .eq("organisation_id", org)
            .eq("status", "approved")
            .lte("starts_on", last)
            .gte("ends_on", first)
            .order("starts_on")
            .order("id")
            .range(a, b),
        ),
        supabase.from("leave_types").select("id, name").eq("organisation_id", org),
        listTeam(ws),
      ]);
      if (rows.error || !rows.data) return failed("calendar leave", rows.error);
      const typeName = new Map((types.data ?? []).map((x) => [x.id, x.name]));
      const person = new Map(team.map((m) => [m.membershipId, m]));
      const out: CalLeave[] = [];
      for (const l of rows.data) {
        const p = person.get(l.membership_id);
        if (!p) continue;
        if (p.locationIds.length > 0 && !p.locationIds.some((id) => ids.has(id))) continue;
        out.push({
          id: l.id,
          name: p.name,
          type: (l.leave_type_id && typeName.get(l.leave_type_id)) || null,
          startsOn: l.starts_on,
          endsOn: l.ends_on,
        });
      }
      return ok(out);
    };

    const [ev, lv] = await Promise.all([events(), leave()]);
    return { events: ev, leave: lv };
  },
);

/**
 * Operational Health per area (`operational_health`, owner approval 09/12/2026): this week's
 * and last week's counts for the areas the person may see, for one property or every property
 * they can see. Shared by the ring and the by-area card (one query). The function leaves out
 * areas whose module is off or that the person cannot see, so an empty list means "no data".
 */
export const loadHealth = cache(
  async (ws: Workspace, scope: PropertyScope): Promise<Loaded<HealthArea[]>> => {
    if (scope.locationIds.length === 0) return ok([]);
    const location = scope.mode === "one" ? (scope.current?.id ?? null) : null;
    const supabase = await createClient();
    // One more try after a statement timeout only (see retryAfterTimeout).
    const { data, error } = await retryAfterTimeout(() =>
      supabase.rpc("operational_health", { p_org: ws.organisation.id, p_location: location }),
    );
    if (error || !data) return failed("operational health", error);
    return ok(toHealthAreas(data));
  },
);
