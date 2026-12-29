import "server-only";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { addDays } from "@/core/time";
import { can, type Workspace } from "@/core/tenancy";
import { suggestedHours } from "./forecast";
import { coversWholeProperty } from "./scope";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const weekdayOf = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/** Blackout dates overlapping a range (visible to everyone at the property). */
export async function loadBlackouts(
  supabase: Supabase,
  org: string,
  locationId: string,
  from: string,
  to: string,
) {
  const { data } = await loaded(
    supabase
      .from("rota_events")
      .select("name, starts_on, ends_on")
      .eq("organisation_id", org)
      .eq("location_id", locationId)
      .eq("kind", "blackout")
      .lte("starts_on", to)
      .gte("ends_on", from),
  );
  return (data ?? []).map((b) => ({ name: b.name, startsOn: b.starts_on, endsOn: b.ends_on }));
}

/**
 * Forecast covers by day at a property, for a rota manager. The forecast itself (with sales and
 * notes) is for people who plan the whole property; someone who runs one department gets the
 * covers alone from rota_covers(). Up to 63 days.
 */
export async function loadDailyCovers(
  supabase: Supabase,
  ws: Workspace,
  locationId: string,
  from: string,
  to: string,
) {
  if (coversWholeProperty(ws, locationId))
    return supabase
      .from("rota_forecasts")
      .select("day, covers")
      .eq("organisation_id", ws.organisation.id)
      .eq("location_id", locationId)
      .gte("day", from)
      .lte("day", to);
  return supabase.rpc("rota_covers", {
    p_org: ws.organisation.id,
    p_location: locationId,
    p_from: from,
    p_to: to,
  });
}

/**
 * A week's planning calendar at a property for the rota board. RLS decides what
 * comes back: everyone gets opening hours, time bands and events; the covers forecast,
 * comments and the lock state only reach rota managers, and budgets only those who plan
 * the whole property.
 */
export async function loadWeekCalendar(ws: Workspace, locationId: string, monday: string) {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const sunday = addDays(monday, 6);
  const [hours, bands, events, forecasts, comments, budget, lock, settings] = await Promise.all([
    loaded(
      supabase
        .from("rota_opening_hours")
        .select("weekday, closed, opens_at, closes_at")
        .eq("organisation_id", org)
        .eq("location_id", locationId),
    ),
    loaded(
      supabase
        .from("rota_time_bands")
        .select("name, starts_at, ends_at")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .order("starts_at"),
    ),
    loaded(
      supabase
        .from("rota_events")
        .select("kind, name, starts_on, ends_on")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .lte("starts_on", sunday)
        .gte("ends_on", monday)
        .order("starts_on"),
    ),
    loaded(
      can(ws, "rota.manage")
        ? loadDailyCovers(supabase, ws, locationId, monday, sunday)
        : Promise.resolve({ data: [] as { day: string; covers: number | null }[] }),
    ),
    loaded(
      supabase
        .from("rota_comments")
        .select("day")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .gte("day", monday)
        .lte("day", sunday),
    ),
    loaded(
      supabase
        .from("rota_budgets")
        .select("hours_budget, cost_budget_pence")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .eq("week_start", monday)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("rota_week_locks")
        .select("locked_at")
        .eq("organisation_id", org)
        .eq("location_id", locationId)
        .eq("week_start", monday)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("rota_settings")
        .select("covers_per_labour_hour")
        .eq("organisation_id", org)
        .maybeSingle(),
    ),
  ]);
  const ratio = settings.data?.covers_per_labour_hour ?? null;
  const byWeekday = new Map((hours.data ?? []).map((h) => [h.weekday, h]));
  const covers = new Map((forecasts.data ?? []).map((f) => [f.day, f.covers]));
  const commentCount = new Map<string, number>();
  for (const c of comments.data ?? []) commentCount.set(c.day, (commentCount.get(c.day) ?? 0) + 1);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  return {
    days: Object.fromEntries(
      days.map((d) => {
        const h = byWeekday.get(weekdayOf(d));
        const c = covers.get(d) ?? null;
        return [
          d,
          {
            hours: h
              ? h.closed
                ? "closed"
                : `${h.opens_at?.slice(0, 5)}–${h.closes_at?.slice(0, 5)}`
              : null,
            events: (events.data ?? [])
              .filter((e) => e.starts_on <= d && d <= e.ends_on)
              .map((e) => ({ kind: e.kind, name: e.name })),
            covers: c,
            suggested: suggestedHours(c, ratio),
            comments: commentCount.get(d) ?? 0,
          },
        ];
      }),
    ),
    bands: (bands.data ?? []).map((b) => ({
      name: b.name,
      start: b.starts_at.slice(0, 5),
      end: b.ends_at.slice(0, 5),
    })),
    locked: !!lock.data,
    hoursBudget:
      budget.data?.hours_budget === undefined || budget.data?.hours_budget === null
        ? null
        : Number(budget.data.hours_budget),
    costBudgetPence:
      budget.data?.cost_budget_pence === undefined || budget.data?.cost_budget_pence === null
        ? null
        : Number(budget.data.cost_budget_pence),
  };
}

export type ForecastMeals = {
  breakfast_covers: number | null;
  lunch_covers: number | null;
  dinner_covers: number | null;
};

/**
 * Expected guests per meal by day (people who plan the whole property, by RLS). A failed read gives null,
 * so the page can say so and still show the rest.
 */
export async function loadForecastMeals(
  org: string,
  locationId: string,
  from: string,
  to: string,
): Promise<Map<string, ForecastMeals> | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("rota_forecasts")
    .select("day, breakfast_covers, lunch_covers, dinner_covers")
    .eq("organisation_id", org)
    .eq("location_id", locationId)
    .gte("day", from)
    .lte("day", to);
  if (error || !data) return null;
  return new Map(data.map(({ day, ...meals }) => [day, meals]));
}
