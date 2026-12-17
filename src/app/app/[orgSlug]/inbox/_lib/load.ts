import "server-only";

import type { Workspace } from "@/core/tenancy";
import { waitingOnOthers, type WaitingRow } from "@/core/inbox";
import { createClient } from "@/lib/supabase/server";

/** At most this many of each kind (the full lists stay on their own pages). */
const EACH = 50;

/**
 * My work's "Waiting on others" (Phase A4): the person's own open leave and availability
 * requests, shift swaps they offered, and issues and faults they reported, each read only when
 * its module is on (RLS as the person). Only dates, statuses and titles are read: never a note,
 * a reason or a decision note. Null when any source could not be read, so the page never says
 * "nothing waiting" by mistake.
 */
export async function loadWaiting(ws: Workspace): Promise<WaitingRow[] | null> {
  const supabase = await createClient();
  const org = ws.organisation.id;
  const me = ws.membershipId;
  const m = ws.enabledModules;
  const rota = m.has("rota") && me;
  const none = Promise.resolve({ data: [] as never[], error: null });

  const [leave, availability, swaps, issues, faults] = await Promise.all([
    rota
      ? supabase
          .from("leave_requests")
          .select("id, membership_id, status, starts_on, ends_on, created_at")
          .eq("organisation_id", org)
          .eq("membership_id", me)
          .in("status", ["pending", "clarification_requested"])
          .order("created_at", { ascending: false })
          .limit(EACH)
      : none,
    rota
      ? supabase
          .from("availability")
          .select("id, membership_id, status, starts_on, ends_on, created_at")
          .eq("organisation_id", org)
          .eq("membership_id", me)
          .in("status", ["pending", "clarification_requested"])
          .order("created_at", { ascending: false })
          .limit(EACH)
      : none,
    rota
      ? supabase
          .from("shift_swaps")
          .select("id, from_membership_id, status, created_at")
          .eq("organisation_id", org)
          .eq("from_membership_id", me)
          .in("status", ["offered", "accepted"])
          .order("created_at", { ascending: false })
          .limit(EACH)
      : none,
    m.has("incidents")
      ? supabase
          .from("incident_reports")
          .select("id, reported_by, status, title, reported_at")
          .eq("organisation_id", org)
          .eq("reported_by", ws.user.id)
          .neq("status", "resolved")
          .order("reported_at", { ascending: false })
          .limit(EACH)
      : none,
    m.has("maintenance")
      ? supabase
          .from("mt_jobs")
          .select("id, reported_by, status, title, reported_at")
          .eq("organisation_id", org)
          .eq("reported_by", ws.user.id)
          .in("status", ["reported", "assigned", "waiting"])
          .order("reported_at", { ascending: false })
          .limit(EACH)
      : none,
  ]);
  if (leave.error || availability.error || swaps.error || issues.error || faults.error) {
    console.error("my work: waiting could not be read");
    return null;
  }

  const rows: WaitingRow[] = [
    ...(leave.data ?? []).map((r) => ({
      kind: "leave" as const,
      id: r.id,
      ownerId: r.membership_id,
      status: r.status,
      at: r.created_at,
      title: null,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
    })),
    ...(availability.data ?? []).map((r) => ({
      kind: "availability" as const,
      id: r.id,
      ownerId: r.membership_id,
      status: r.status,
      at: r.created_at,
      title: null,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
    })),
    ...(swaps.data ?? []).map((r) => ({
      kind: "swap" as const,
      id: r.id,
      ownerId: r.from_membership_id,
      status: r.status,
      at: r.created_at,
      title: null,
    })),
    ...(issues.data ?? []).map((r) => ({
      kind: "issue" as const,
      id: r.id,
      ownerId: r.reported_by,
      status: r.status,
      at: r.reported_at,
      title: r.title,
    })),
    ...(faults.data ?? []).map((r) => ({
      kind: "fault" as const,
      id: r.id,
      ownerId: r.reported_by,
      status: r.status,
      at: r.reported_at,
      title: r.title,
    })),
  ];
  // The queries already ask for the person's own open items; the pure filter is the second
  // check (and the tested one).
  return waitingOnOthers(rows, { userId: ws.user.id, membershipId: me });
}

/** My work's "Updates": the person's latest notifications (RLS: only their own). */
export async function loadUpdates(ws: Workspace) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, title, link, read_at, created_at")
    .eq("organisation_id", ws.organisation.id)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(30);
  if (error) return null;
  return data ?? [];
}
