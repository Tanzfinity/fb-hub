import "server-only";
import type { Workspace } from "@/core/tenancy";
import { addDays, londonToday, nowMs } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { loadEntitlementFacts } from "@/modules/rota/entitlement-data";
import { allowanceAfter, NO_SUCH_FUNCTION, type LeaveCheck } from "./leave-check";
import { shiftsDuring } from "./logic";

/** The checks for these waiting leave requests, by request id (RLS: only people the caller manages). */
export async function loadLeaveChecks(
  ws: Workspace,
  ids: string[],
): Promise<ReadonlyMap<string, LeaveCheck>> {
  if (!ids.length) return new Map();
  const supabase = await createClient();
  const org = ws.organisation.id;
  const today = londonToday();
  const { data: rows } = await loaded(
    supabase
      .from("leave_requests")
      .select("id, membership_id, kind, starts_on, ends_on, start_time, end_time")
      .eq("organisation_id", org)
      .in("id", ids),
  );
  if (!rows?.length) return new Map();
  const from = rows.reduce((m, r) => (r.starts_on < m ? r.starts_on : m), rows[0]!.starts_on);
  const to = rows.reduce((m, r) => (r.ends_on > m ? r.ends_on : m), rows[0]!.ends_on);
  const holiday = rows.filter((r) => r.kind === "annual_leave");
  const [shifts, elsewhere, facts] = await Promise.all([
    fetchAll((a, b) =>
      supabase
        .from("shifts")
        .select("id, membership_id, location_id, starts_at, ends_at")
        .eq("organisation_id", org)
        .eq("status", "published")
        .in("membership_id", [...new Set(rows.map((r) => r.membership_id))])
        .gte("starts_at", new Date(nowMs()).toISOString())
        .gte("starts_at", `${addDays(from, -1)}T00:00:00Z`)
        .lt("starts_at", `${addDays(to, 2)}T00:00:00Z`)
        .order("starts_at")
        .order("id")
        .range(a, b),
    ),
    supabase.rpc("leave_shifts_elsewhere", { p_ids: rows.map((r) => r.id) }),
    holiday.length
      ? loadEntitlementFacts(supabase, org, [
          ...new Set(holiday.map((r) => r.membership_id)),
        ]).catch(() => null)
      : new Map(),
  ]);
  // Before the database has the function there is nothing to say; any other failure is said.
  const failed =
    Boolean(shifts.error) ||
    (elsewhere.error !== null && elsewhere.error.code !== NO_SUCH_FUNCTION);
  const hidden = new Map((elsewhere.data ?? []).map((e) => [e.request_id, e.shifts]));
  const list = (shifts.data ?? []).map((s) => ({
    id: s.id,
    membershipId: s.membership_id,
    locationId: s.location_id,
    startsAt: s.starts_at,
    endsAt: s.ends_at,
  }));
  return new Map(
    rows.map((r) => {
      const when = {
        id: r.id,
        kind: "leave" as const,
        status: "pending" as const,
        startsOn: r.starts_on,
        endsOn: r.ends_on,
        weekday: null,
        startTime: r.start_time,
        endTime: r.end_time,
        recordedBy: null,
      };
      const f = r.kind === "annual_leave" ? facts?.get(r.membership_id) : undefined;
      return [
        r.id,
        {
          shifts: failed ? null : shiftsDuring(list, r.membership_id, when, today),
          elsewhere: hidden.get(r.id) ?? 0,
          allowance: f
            ? allowanceAfter(
                f,
                { startsOn: r.starts_on, endsOn: r.ends_on, startTime: r.start_time },
                today,
              )
            : null,
          allowanceFailed: facts === null && r.kind === "annual_leave",
        },
      ];
    }),
  );
}
