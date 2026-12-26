import type { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";

type Row = {
  membership_id: string;
  kind: "leave" | "day_off" | "unavailable";
  starts_on: string | null;
  ends_on: string | null;
  weekday: number | null;
  start_time: string | null;
  end_time: string | null;
};

/**
 * Days somebody added from another property cannot work. Their leave and availability belong to the
 * managers of their own property, so the database gives only the days (rota_visitors_away): never the
 * kind of leave, the reason or a note.
 */
export function splitAway(rows: readonly Row[] | null) {
  const days: { membership_id: string; starts_on: string; ends_on: string }[] = [];
  const unavailable: {
    membership_id: string;
    weekday: number | null;
    start_time: string | null;
    end_time: string | null;
    note: null;
    starts_on: string | null;
    ends_on: string | null;
  }[] = [];
  for (const r of rows ?? []) {
    if (r.kind === "unavailable")
      unavailable.push({
        membership_id: r.membership_id,
        weekday: r.weekday,
        start_time: r.start_time,
        end_time: r.end_time,
        note: null,
        starts_on: r.starts_on,
        ends_on: r.ends_on,
      });
    else if (r.starts_on && r.ends_on)
      days.push({ membership_id: r.membership_id, starts_on: r.starts_on, ends_on: r.ends_on });
  }
  return { days, unavailable };
}

export async function visitorsAway(
  ws: Workspace,
  supabase: Awaited<ReturnType<typeof createClient>>,
  from: string,
  to: string,
) {
  if (!can(ws, "rota.manage") || !ws.enabledModules.has("rota"))
    return { ...splitAway(null), error: null };
  return awayBetween(supabase, ws.organisation.id, from, to);
}

/** The same for one who is known to plan the rota. Always look at `error`: without it, away looks free. */
export async function awayBetween(
  supabase: Awaited<ReturnType<typeof createClient>>,
  org: string,
  from: string,
  to: string,
) {
  const { data, error } = await supabase.rpc("rota_visitors_away", {
    p_org: org,
    p_from: from,
    p_to: to,
  });
  return { ...splitAway(data as Row[] | null), error };
}

/**
 * Whether somebody works at a property whose shifts this manager does not see: the rest, weekly-hours
 * and young-worker checks leave those hours out, and the screen says so.
 */
export function worksBeyond(ws: Workspace, locationIds: readonly string[]) {
  return (
    !ws.permissions.has("locations.access_all") &&
    locationIds.some((l) => !ws.assignedLocationIds.has(l))
  );
}
