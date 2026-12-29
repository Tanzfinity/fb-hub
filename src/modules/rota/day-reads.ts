import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { addDays, londonLocalToIso, nowMs } from "@/core/time";
import { awayBetween } from "./visitors-away";

/**
 * One day's rota, clocking and leave, as the Overview, Today and "Who's working" cards read
 * them (22/12/2026). Each read is request-cached on plain values, so cards on one page that ask
 * for the same day and properties share one query instead of repeating it. Callers check the
 * module and permission first; all reads run as the signed-in person under RLS.
 */
export type DayShift = {
  id: string;
  location_id: string;
  membership_id: string | null;
  starts_at: string;
  ends_at: string;
  break_minutes: number;
  role_label: string | null;
};
export type DayEntry = {
  id: string;
  location_id: string;
  shift_id: string | null;
  membership_id: string;
  clock_in_at: string;
  clock_out_at: string | null;
};

const bounds = (day: string) => {
  const from = londonLocalToIso(`${day}T00:00`)!;
  return {
    from,
    to: londonLocalToIso(`${addDays(day, 1)}T00:00`)!,
    since: new Date(Date.parse(from) - 24 * 3600 * 1000).toISOString(),
  };
};
/** The same properties in any order are the same read. */
const keyOf = (locationIds: readonly string[]) => [...locationIds].sort().join(",");

const shiftsRead = cache(async (org: string, places: string, day: string) => {
  const { from, to } = bounds(day);
  const supabase = await createClient();
  return fetchAll<DayShift>((a, b) =>
    supabase
      .from("shifts")
      .select("id, location_id, membership_id, starts_at, ends_at, break_minutes, role_label")
      .eq("organisation_id", org)
      .in("location_id", places.split(","))
      .eq("status", "published")
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at")
      .order("id")
      .range(a, b),
  );
});

/** Published shifts touching the day at these properties. */
export const dayShifts = (org: string, locationIds: readonly string[], day: string) =>
  shiftsRead(org, keyOf(locationIds), day);

const entriesRead = cache(async (org: string, places: string, day: string) => {
  const { from, to, since } = bounds(day);
  const supabase = await createClient();
  return fetchAll<DayEntry>((a, b) =>
    supabase
      .from("time_entries")
      .select("id, location_id, shift_id, membership_id, clock_in_at, clock_out_at")
      .eq("organisation_id", org)
      .in("location_id", places.split(","))
      // Anyone on the clock that day, including overnight shifts that started the evening
      // before (clocked in before midnight, still working).
      .gte("clock_in_at", since)
      .lt("clock_in_at", to)
      // (A clock-out forgotten more than 24 hours ago is not somebody at work.)
      .or(
        `clock_out_at.gt.${from},and(clock_out_at.is.null,no_clock_out.is.false,clock_in_at.gte.${new Date(nowMs() - 864e5).toISOString()})`,
      )
      .order("clock_in_at")
      .order("id")
      .range(a, b),
  );
});

/** Clockings on the day at these properties. */
export const dayEntries = (org: string, locationIds: readonly string[], day: string) =>
  entriesRead(org, keyOf(locationIds), day);

/** Breaks still open that started since the day before. */
export const openBreaks = cache(async (org: string, day: string) => {
  const { since } = bounds(day);
  const supabase = await createClient();
  return fetchAll<{ entry_id: string; started_at: string }>((a, b) =>
    supabase
      .from("time_breaks")
      .select("entry_id, started_at")
      .eq("organisation_id", org)
      .is("ended_at", null)
      .gte("started_at", since)
      .order("started_at")
      .order("id")
      .range(a, b),
  );
});

type DayLeave = { membership_id: string; leave_type_id: string | null; visitor?: true };

/**
 * Approved leave covering the day (what the viewer may see). For somebody who plans the rota
 * (`planner`), also the days away of people from another property: `visitor`, without the reason.
 */
export const leaveOn = cache(async (org: string, day: string, planner: boolean) => {
  const supabase = await createClient();
  const [own, away] = await Promise.all([
    fetchAll<DayLeave>((a, b) =>
      supabase
        .from("leave_requests")
        .select("membership_id, leave_type_id")
        .eq("organisation_id", org)
        .eq("status", "approved")
        .lte("starts_on", day)
        .gte("ends_on", day)
        .order("id")
        .range(a, b),
    ),
    planner ? awayBetween(supabase, org, day, day) : null,
  ]);
  return {
    data: [
      ...(own.data ?? []),
      ...(away?.days ?? []).map((d): DayLeave => ({
        membership_id: d.membership_id,
        leave_type_id: null,
        visitor: true,
      })),
    ],
    error: own.error ?? away?.error ?? null,
  };
});
