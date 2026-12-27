import "server-only";
import { cache } from "react";
import { can, type Workspace } from "@/core/tenancy";
import { addDays, isoToLondonLocal, londonLocalToIso } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { loadBills, loadSoFar } from "@/modules/finance/data";
import { dueSoon } from "@/modules/finance/overview";
import { addMonths, monthOf } from "@/modules/finance/months";
import { loadBoard } from "@/modules/housekeeping/data";
import { getFigures } from "@/modules/pms/queries";
import { loadDailyCovers } from "@/modules/rota/calendar";
import { weekState, type WeekState } from "@/modules/rota/head";
import { overtimeWeeks } from "@/modules/rota/reports";
import { coversWholeProperty } from "@/modules/rota/scope";
import { wasteWeekTotals } from "@/modules/stock/waste";
import { mondayOf, type Loaded } from "../../_dashboard/data";
import { gates } from "../../_dashboard/gates";
import { hoursByDepartment, salesOn, weekOf } from "./week";

/**
 * What the week of one property is made of, from the parts of the app that the person can open. Each read checks its own module and
 * permission first, runs as the person, and says when it failed: never £0. Finance has nothing of the other modules in it.
 */

const HIDDEN = { data: null, error: "hidden" } as const;
const ok = <T>(data: T) => ({ data, error: null }) as const;

async function read<T>(what: string, gate: boolean, load: () => Promise<T>): Promise<Loaded<T>> {
  if (!gate) return HIDDEN;
  try {
    return ok(await load());
  } catch (e) {
    console.error(`finance week: ${what} failed`, e instanceof Error ? e.message : "");
    return { data: null, error: "failed" };
  }
}
function must<T>(r: { data: T | null; error: { code?: string } | null }): NonNullable<T> {
  if (r.error || r.data === null || r.data === undefined)
    throw new Error(r.error?.code ?? "no data");
  return r.data as NonNullable<T>;
}

const dayAt = (day: string) => londonLocalToIso(`${day}T00:00`)!;
const on = (ws: Workspace, m: Parameters<Workspace["enabledModules"]["has"]>[0]) =>
  ws.enabledModules.has(m);

const rooms = (ws: Workspace, place: string, from: string, to: string) =>
  read("rooms", gates.pms(ws), () => getFigures(ws.organisation.id, [place], from, to));
/** Made up by a hotel system that is in practice mode. */
const practice = (list: { source: string }[] | null) =>
  !!list?.some((f) => f.source === "practice");

const events = (ws: Workspace, place: string, from: string, to: string) =>
  read("events", gates.events(ws), async () => {
    const supabase = await createClient();
    return must(
      await fetchAll<{ id: string; title: string; starts_at: string }>((a, b) =>
        supabase
          .from("ev_events")
          .select("id, title, starts_at")
          .eq("organisation_id", ws.organisation.id)
          .eq("location_id", place)
          .eq("status", "confirmed")
          .gte("starts_at", dayAt(from))
          .lt("starts_at", dayAt(addDays(to, 1)))
          .order("starts_at")
          .order("id")
          .range(a, b),
      ),
    ).map((e) => ({ ...e, day: isoToLondonLocal(e.starts_at).slice(0, 10) }));
  });

/** A week of the rota beside its budget. */
export const loadWeek = cache(
  async (ws: Workspace, place: string, monday: string, today: string) => {
    const org = ws.organisation.id;
    const sunday = addDays(monday, 6);
    const plans = on(ws, "rota") && can(ws, "rota.manage");
    const whole = plans && coversWholeProperty(ws, place);
    const supabase = await createClient();
    const [booked, forecast, cost, budget, state, booking] = await Promise.all([
      // The hotel system sends today and the 13 days after it.
      rooms(ws, place, monday, sunday),
      read("covers", plans, async () => {
        if (!whole)
          return must(await loadDailyCovers(supabase, ws, place, monday, sunday)).map((c) => ({
            day: c.day,
            covers: c.covers,
            pence: null,
          }));
        return must(
          await supabase
            .from("rota_forecasts")
            .select("day, covers, sales_pence")
            .eq("organisation_id", org)
            .eq("location_id", place)
            .gte("day", monday)
            .lte("day", sunday),
        ).map((c) => ({ day: c.day, covers: c.covers, pence: c.sales_pence }));
      }),
      read("rota cost", gates.labour(ws), async () =>
        must(
          await supabase.rpc("labour_cost", {
            p_org: org,
            p_location: place,
            p_from: monday,
            p_to: sunday,
          }),
        ).map((c) => ({
          day: c.work_date,
          // As the Rota: training is not in the budget.
          pence: Number(c.cost_pence),
          uncosted: c.uncosted_shifts,
        })),
      ),
      read("rota budget", whole, async () => {
        const { data, error } = await supabase
          .from("rota_budgets")
          .select("cost_budget_pence")
          .eq("organisation_id", org)
          .eq("location_id", place)
          .eq("week_start", monday)
          .maybeSingle();
        if (error) throw new Error(error.code);
        return data?.cost_budget_pence ?? null;
      }),
      read("rota state", whole, async (): Promise<WeekState> => {
        const list = must(
          await fetchAll<{ id: string; status: string; changed_since_publish: boolean }>((a, b) =>
            supabase
              .from("shifts")
              .select("id, status, changed_since_publish")
              .eq("organisation_id", org)
              .eq("location_id", place)
              .gte("starts_at", dayAt(monday))
              .lt("starts_at", dayAt(addDays(monday, 7)))
              .order("id")
              .range(a, b),
          ),
        );
        const published = list.filter((s) => s.status === "published");
        const changed = published.filter((s) => s.changed_since_publish).length;
        return weekState({
          drafts: list.filter((s) => s.status === "draft").length,
          changed,
          removed: 0,
          published: published.length - changed,
        });
      }),
      events(ws, place, monday, sunday),
    ]);
    return {
      /** Something could not be read: the page says so. */
      failed: [booked, forecast, cost, budget, state, booking].some((x) => x.error === "failed"),
      sees: {
        rooms: !!booked.data?.length,
        covers: !!forecast.data,
        sales: whole,
        cost: !!cost.data,
      },
      costFailed: cost.error === "failed",
      practice: practice(booked.data),
      hasBudget: budget.data != null,
      state: state.data,
      canChange: whole && sunday >= today,
      week: weekOf({
        monday,
        rooms: booked.data?.map((r) => ({ day: r.day, rooms: r.inhouse_rooms })) ?? null,
        covers: forecast.data,
        cost: cost.data,
        budgetPence: budget.data ?? null,
        events: booking.data ?? [],
      }),
    };
  },
);
export type WeekLoaded = Awaited<ReturnType<typeof loadWeek>>;

/** The last complete day: what was sold and how many hours were worked. */
export const loadYesterday = cache(async (ws: Workspace, place: string, today: string) => {
  const org = ws.organisation.id;
  const day = addDays(today, -1);
  const month = monthOf(day);
  const [sales, hours] = await Promise.all([
    read("sales", can(ws, "finance.view"), async () => {
      // The same weekday before can be in the month before.
      const last = addDays(day, -7);
      const [at, older] = await Promise.all(
        [...new Set([month, monthOf(last)])].map(async (m) =>
          (await loadSoFar(ws, place, m)).places.find((p) => p.locationId === place),
        ),
      );
      if (!at) throw new Error("no place");
      if (monthOf(last) === month) return salesOn(at, day);
      return { ...salesOn(at, day), before: older ? salesOn(older, last).total : null };
    }),
    read(
      "hours",
      // Without time.manage the open clock-ins of other people can't be read, and the hours would look complete.
      gates.labour(ws) &&
        on(ws, "time_attendance") &&
        can(ws, "rota.view") &&
        can(ws, "time.manage"),
      async () => {
        const supabase = await createClient();
        const [worked, shifts, names, open] = await Promise.all([
          supabase.rpc("labour_cost_breakdown", { p_org: org, p_from: day, p_to: day }),
          fetchAll<{
            id: string;
            department_id: string | null;
            membership_id: string | null;
            starts_at: string;
            ends_at: string;
            break_minutes: number;
          }>((a, b) =>
            supabase
              .from("shifts")
              .select("id, department_id, membership_id, starts_at, ends_at, break_minutes")
              .eq("organisation_id", org)
              .eq("location_id", place)
              .eq("status", "published")
              .not("membership_id", "is", null)
              .gte("starts_at", dayAt(day))
              .lt("starts_at", dayAt(today))
              .order("id")
              .range(a, b),
          ),
          supabase.from("departments").select("id, name").eq("organisation_id", org),
          supabase
            .from("time_entries")
            .select("id", { count: "exact", head: true })
            .eq("organisation_id", org)
            .eq("location_id", place)
            .is("clock_out_at", null)
            .gte("clock_in_at", dayAt(day))
            .lt("clock_in_at", dayAt(today)),
        ]);
        if (open.error) throw new Error(open.error.code);
        return {
          open: open.count ?? 0,
          ...hoursByDepartment({
            day,
            shifts: must(shifts),
            worked: must(worked)
              .filter((w) => w.location_id === place)
              .map((w) => ({
                department_id: w.department_id,
                minutes: w.worked_minutes + w.training_minutes,
              })),
            names: new Map(must(names).map((d) => [d.id, d.name])),
          }),
        };
      },
    ),
  ]);
  return { day, sales, hours };
});

/** What else is waiting at the property this week. */
export async function loadWaiting(ws: Workspace, place: string, today: string) {
  const org = ws.organisation.id;
  const monday = mondayOf(today);
  const supabase = await createClient();
  const times = on(ws, "time_attendance") && can(ws, "time.manage");
  const [outOfUse, overtime, timesheets, waste] = await Promise.all([
    read("rooms out of use", on(ws, "housekeeping") && can(ws, "housekeeping.manage"), async () => {
      const board = await loadBoard(ws, supabase, place);
      if (board.failed) throw new Error("board");
      return board.rooms.filter((r) => r.service !== "in_service").length;
    }),
    read("overtime", times && coversWholeProperty(ws, place), async () => {
      const list = overtimeWeeks(
        must(
          await supabase.rpc("overtime_summary", {
            p_location: place,
            p_from: monday,
            p_to: today,
          }),
        ),
      );
      return { people: list.length, minutes: list.reduce((n, w) => n + w.overMinutes, 0) };
    }),
    read("timesheets", times, async () => {
      const { count, error } = await supabase
        .from("time_entries")
        .select("id", { count: "exact", head: true })
        .eq("organisation_id", org)
        .eq("location_id", place)
        .eq("status", "completed")
        .neq("membership_id", ws.membershipId)
        .lt("clock_in_at", dayAt(today));
      if (error) throw new Error(error.code);
      return count ?? 0;
    }),
    read("waste", on(ws, "stock") && can(ws, "stock.manage"), async () =>
      wasteWeekTotals(
        must(
          await supabase.rpc("st_waste_week", {
            p_organisation_id: org,
            p_location_id: place,
            p_week_start: monday,
          }),
        ),
      ),
    ),
  ]);
  return { outOfUse, overtime, timesheets, waste };
}

const DAYS = 14;
/** The days ahead at one property: what is booked and what falls due. */
export async function loadAhead(ws: Workspace, place: string, today: string) {
  const to = addDays(today, DAYS - 1);
  const [booked, covers, confirmed, bills] = await Promise.all([
    rooms(ws, place, today, to),
    read("covers", gates.covers(ws), async () =>
      must(await loadDailyCovers(await createClient(), ws, place, today, to)),
    ),
    events(ws, place, today, to),
    read("bills", can(ws, "finance.view"), async () =>
      dueSoon(await loadBills(ws, place, addMonths(monthOf(today), -3), monthOf(to)), today, to),
    ),
  ]);
  return {
    from: today,
    to,
    days: DAYS,
    booked,
    practice: practice(booked.data),
    covers,
    confirmed,
    bills,
  };
}
