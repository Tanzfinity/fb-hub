import "server-only";
import { cache } from "react";
import { getCurrentProperty } from "@/core/properties";
import { can, type Workspace } from "@/core/tenancy";
import { londonToday, nowMs } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { asAnnounced, mineOrAnnouncedMine } from "@/modules/rota/announced";
import { todayShifts, toDoNow } from "./summaries";

/**
 * What the staff's Today shows, read once for the phone's cards and the computer's: both are in
 * the page and the screen's width decides which is seen. Under the person's own RLS. `null` means
 * the read failed, never "nothing".
 */

export type ClockState = {
  state: "in" | "break" | "out";
  clock_in_at?: string;
  configured: boolean;
  method: string | null;
};

/** Today's shifts as announced (else the next one), and the clock when it is set up here. */
export const readTodayShift = cache(async (ws: Workspace) => {
  const supabase = await createClient();
  const nowIso = new Date(nowMs()).toISOString();
  const canClock = ws.enabledModules.has("time_attendance") && can(ws, "time.clock");
  const [{ current }, shifts] = await Promise.all([
    getCurrentProperty(ws),
    supabase
      .from("shifts")
      .select(
        "id, membership_id, starts_at, ends_at, role_label, changed_since_publish, published_version",
      )
      .eq("organisation_id", ws.organisation.id)
      .or(mineOrAnnouncedMine(ws.membershipId))
      .eq("status", "published")
      .gt("ends_at", nowIso)
      .order("starts_at")
      .order("id")
      .limit(10),
  ]);
  if (shifts.error) return null;
  let clock: ClockState | null = null;
  if (canClock && current) {
    const { data, error } = await supabase.rpc("clock_status", {
      p_org: ws.organisation.id,
      p_location: current.id,
    });
    if (!error) clock = data as ClockState | null;
  }
  const mine = (shifts.data ?? [])
    .map(asAnnounced)
    .filter((x) => x.membership_id === ws.membershipId);
  return {
    view: todayShifts(mine, nowIso, londonToday()),
    clock: clock?.configured ? clock : null,
  };
});

/** Unfinished checklists here and my open tasks, soonest due first. */
export const readToDo = cache(async (ws: Workspace) => {
  const supabase = await createClient();
  const none = Promise.resolve({ data: [], error: null });
  const [{ current }, checks, tasks] = await Promise.all([
    getCurrentProperty(ws),
    ws.enabledModules.has("daily_operations")
      ? supabase.rpc("todays_checklists", { p_organisation_id: ws.organisation.id })
      : none,
    ws.enabledModules.has("tasks")
      ? supabase
          .from("tasks")
          .select("id, title, due_at")
          .eq("organisation_id", ws.organisation.id)
          // Mine, or anyone in my role (as on the Tasks page).
          .or(`assignee_id.eq.${ws.user.id},assigned_role_id.eq.${ws.role.id}`)
          .eq("status", "open")
          .order("due_at", { ascending: true, nullsFirst: false })
          .order("id")
          // The phone's card counts them.
          .limit(500)
      : none,
  ]);
  if (checks.error || tasks.error) return null;
  return toDoNow(checks.data ?? [], tasks.data ?? [], {
    now: new Date(nowMs()).toISOString(),
    today: londonToday(),
    locationId: current?.id ?? null,
  });
});

/** Today's briefings here, those still to acknowledge first, and what I have acknowledged. */
export const readBriefings = cache(async (ws: Workspace) => {
  const supabase = await createClient();
  const [{ current }, briefings, acks] = await Promise.all([
    getCurrentProperty(ws),
    supabase
      .from("briefings")
      .select("id, title, body, requires_ack, location_id, published_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("briefing_date", londonToday())
      .is("archived_at", null)
      .order("published_at", { ascending: false })
      .limit(5),
    supabase
      .from("briefing_acknowledgements")
      .select("briefing_id, acknowledged_at")
      .eq("organisation_id", ws.organisation.id)
      .eq("user_id", ws.user.id)
      // Newest first, so the 1,000-row cap never drops today's confirmations.
      .order("acknowledged_at", { ascending: false })
      .limit(500),
  ]);
  if (briefings.error || acks.error) return null;
  const acked = new Map((acks.data ?? []).map((a) => [a.briefing_id, a.acknowledged_at]));
  const todays = (briefings.data ?? [])
    .filter((b) => !current || !b.location_id || b.location_id === current.id)
    .sort(
      (a, b) =>
        Number(a.requires_ack && acked.has(a.id)) - Number(b.requires_ack && acked.has(b.id)),
    );
  return { todays, acked };
});
