import "server-only";
import { partFailed } from "@/lib/log";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { retryAfterTimeout } from "@/lib/supabase/retry";
import { can, type Workspace } from "@/core/tenancy";
import { twoStepOk } from "@/core/two-step";
import { nowMs } from "@/core/time";

/** A leave request waiting for this person's decision. */
export type PendingLeave = {
  id: string;
  membershipId: string;
  kind: string;
  /** The leave type's name, e.g. "Holiday". */
  typeName: string | null;
  startsOn: string;
  endsOn: string;
  note: string | null;
};

/** A bill of Finance that this person can approve now. */
export type PendingBill = {
  id: string;
  location_id: string | null;
  supplier_name: string;
  reference: string | null;
  due_date: string | null;
  is_credit: boolean;
  pence: number;
};

export type Approvals = {
  bills: PendingBill[];
  sops: {
    versionId: string;
    documentId: string;
    title: string;
    versionNo: number;
    changeSummary: string | null;
    submittedBy: string | null;
    submittedAt: string | null;
  }[];
  handovers: {
    id: string;
    shiftLabel: string;
    locationId: string;
    authorId: string | null;
    submittedAt: string;
  }[];
  issues: {
    id: string;
    title: string;
    severity: string;
    locationId: string;
    reportedAt: string;
  }[];
  leave: PendingLeave[];
  claims: {
    id: string;
    membershipId: string;
    shiftId: string;
    locationId: string;
    startsAt: string;
    endsAt: string;
  }[];
  availability: {
    id: string;
    membershipId: string;
    /** 1 = Monday for a weekly rule; null for specific dates (startsOn to endsOn). */
    weekday: number | null;
    startTime: string | null;
    endTime: string | null;
    startsOn: string | null;
    endsOn: string | null;
    note: string | null;
  }[];
  swaps: {
    id: string;
    fromMembershipId: string;
    takerMembershipId: string;
    locationId: string;
    startsAt: string;
    endsAt: string;
    returnStartsAt: string | null;
    returnEndsAt: string | null;
  }[];
};

/** Whether this person decides anything the inbox shows (permissions only). */
export function canApprove(ws: Workspace) {
  const m = ws.enabledModules;
  return (
    (m.has("sop_library") && can(ws, "sops.approve")) ||
    (m.has("handovers") && can(ws, "handovers.acknowledge")) ||
    (m.has("incidents") && can(ws, "incidents.manage")) ||
    (m.has("rota") && can(ws, "rota.manage")) ||
    seesBills(ws)
  );
}

/** Bills are opened with two-step sign-in only (never asked for in a demo), as everywhere in Finance. */
const seesBills = (ws: Workspace) =>
  ws.enabledModules.has("finance") && can(ws, "finance.approve_bills") && twoStepOk(ws);
/** The ones that wait for this person, the first due first; the database says which. */
async function getPendingBills(ws: Workspace): Promise<PendingBill[]> {
  if (!seesBills(ws)) return [];
  const supabase = await createClient();
  const { data } = await loaded(
    supabase.rpc("fin_bills_to_approve", { p_org: ws.organisation.id }),
  );
  return ((data ?? []) as unknown as (PendingBill & { approval: string; why: string })[])
    .filter((b) => b.approval === "waiting" && (b.why === "yes" || b.why === "alone"))
    .slice(0, APPROVAL_LIMITS.each);
}

/** Leave requests this person may decide, soonest first (never their own). */
export const getPendingLeave = cache(async (ws: Workspace): Promise<PendingLeave[]> => {
  if (!ws.enabledModules.has("rota") || !can(ws, "rota.manage")) return [];
  const supabase = await createClient();
  const org = ws.organisation.id;
  const [leave, types] = await Promise.all([
    loaded(
      supabase
        .from("leave_requests")
        .select("id, membership_id, kind, leave_type_id, starts_on, ends_on, note")
        .eq("organisation_id", org)
        .eq("status", "pending")
        .neq("membership_id", ws.membershipId)
        .order("starts_on", { ascending: true })
        .limit(APPROVAL_LIMITS.each),
    ),
    loaded(supabase.from("leave_types").select("id, name").eq("organisation_id", org)),
  ]);
  const typeName = new Map((types.data ?? []).map((lt) => [lt.id, lt.name]));
  return (leave.data ?? []).map((l) => ({
    id: l.id,
    membershipId: l.membership_id,
    kind: l.kind,
    typeName: typeName.get(l.leave_type_id) ?? null,
    startsOn: l.starts_on,
    endsOn: l.ends_on,
    note: l.note,
  }));
});

/**
 * Everything waiting on a decision from this person: SOPs to approve,
 * handovers to acknowledge and issues nobody owns yet. Every query runs under
 * the person's own RLS, so property and department scoping apply.
 */
/** How many of each kind the Approvals page reads; a kind at its limit may have more. */
export const APPROVAL_LIMITS = { each: 50, availability: 100 } as const;

export const getApprovals = cache(async (ws: Workspace): Promise<Approvals> => {
  const supabase = await createClient();
  const m = ws.enabledModules;
  const org = ws.organisation.id;
  const since = new Date(nowMs() - 48 * 3600 * 1000).toISOString();

  const rota = m.has("rota") && can(ws, "rota.manage");
  const [bills, sops, handovers, issues, leave, claims, swaps, availability] = await Promise.all([
    getPendingBills(ws),
    loaded(
      m.has("sop_library") && can(ws, "sops.approve")
        ? supabase
            .from("sop_versions")
            .select("id, document_id, version_no, change_summary, submitted_by, submitted_at")
            .eq("organisation_id", org)
            .eq("status", "in_review")
            .order("submitted_at", { ascending: true })
            .limit(APPROVAL_LIMITS.each)
        : Promise.resolve({ data: [] as never[] }),
    ),
    loaded(
      m.has("handovers") && can(ws, "handovers.acknowledge")
        ? supabase
            .from("handovers")
            .select("id, shift_label, location_id, author_id, submitted_at")
            .eq("organisation_id", org)
            .is("acknowledged_at", null)
            .neq("author_id", ws.user.id)
            .gte("submitted_at", since)
            .order("submitted_at", { ascending: true })
            .limit(APPROVAL_LIMITS.each)
        : Promise.resolve({ data: [] as never[] }),
    ),
    loaded(
      m.has("incidents") && can(ws, "incidents.manage")
        ? supabase
            .from("incident_reports")
            .select("id, title, severity, location_id, reported_at")
            .eq("organisation_id", org)
            .is("assigned_to", null)
            .neq("status", "resolved")
            .order("reported_at", { ascending: true })
            .limit(APPROVAL_LIMITS.each)
        : Promise.resolve({ data: [] as never[] }),
    ),
    loaded(getPendingLeave(ws)),
    loaded(
      rota
        ? supabase
            .from("shift_claims")
            .select("id, membership_id, shift_id")
            .eq("organisation_id", org)
            .eq("status", "pending")
            .neq("membership_id", ws.membershipId)
            .order("created_at", { ascending: true })
            .limit(APPROVAL_LIMITS.each)
        : Promise.resolve({ data: [] as never[] }),
    ),
    loaded(
      rota
        ? supabase
            .from("shift_swaps")
            .select("id, shift_id, return_shift_id, from_membership_id, taker_membership_id")
            .eq("organisation_id", org)
            .eq("status", "accepted")
            .neq("from_membership_id", ws.membershipId)
            .neq("taker_membership_id", ws.membershipId)
            .order("created_at", { ascending: true })
            .limit(APPROVAL_LIMITS.each)
        : Promise.resolve({ data: [] as never[] }),
    ),
    loaded(
      rota
        ? supabase
            .from("availability")
            .select("id, membership_id, weekday, start_time, end_time, starts_on, ends_on, note")
            .eq("organisation_id", org)
            .eq("status", "pending")
            .neq("membership_id", ws.membershipId)
            .order("created_at", { ascending: true })
            .limit(APPROVAL_LIMITS.availability)
        : Promise.resolve({ data: [] as never[] }),
    ),
  ]);
  const docIds = [...new Set((sops.data ?? []).map((v) => v.document_id))];
  const { data: docs } = docIds.length
    ? await supabase.from("sop_documents").select("id, title").in("id", docIds)
    : { data: [] as { id: string; title: string }[] };
  const titles = new Map((docs ?? []).map((d) => [d.id, d.title]));
  const shiftIds = [
    ...new Set([
      ...(claims.data ?? []).map((c) => c.shift_id),
      ...(swaps.data ?? []).flatMap((w) => [w.shift_id, w.return_shift_id ?? w.shift_id]),
    ]),
  ];
  const { data: claimShifts } = shiftIds.length
    ? await supabase.from("shifts").select("id, location_id, starts_at, ends_at").in("id", shiftIds)
    : { data: [] as { id: string; location_id: string; starts_at: string; ends_at: string }[] };
  const shiftById = new Map((claimShifts ?? []).map((s) => [s.id, s]));

  return {
    bills,
    sops: (sops.data ?? []).map((v) => ({
      versionId: v.id,
      documentId: v.document_id,
      title: titles.get(v.document_id) ?? "",
      versionNo: v.version_no,
      changeSummary: v.change_summary,
      submittedBy: v.submitted_by,
      submittedAt: v.submitted_at,
    })),
    handovers: (handovers.data ?? []).map((h) => ({
      id: h.id,
      shiftLabel: h.shift_label,
      locationId: h.location_id,
      authorId: h.author_id,
      submittedAt: h.submitted_at,
    })),
    issues: (issues.data ?? []).map((i) => ({
      id: i.id,
      title: i.title,
      severity: i.severity,
      locationId: i.location_id,
      reportedAt: i.reported_at,
    })),
    leave,
    availability: (availability.data ?? []).map((a) => ({
      id: a.id,
      membershipId: a.membership_id,
      weekday: a.weekday,
      startTime: a.start_time,
      endTime: a.end_time,
      startsOn: a.starts_on,
      endsOn: a.ends_on,
      note: a.note,
    })),
    swaps: (swaps.data ?? []).flatMap((w) => {
      const s = shiftById.get(w.shift_id);
      const r = w.return_shift_id ? shiftById.get(w.return_shift_id) : null;
      return s && w.taker_membership_id
        ? [
            {
              id: w.id,
              fromMembershipId: w.from_membership_id,
              takerMembershipId: w.taker_membership_id,
              locationId: s.location_id,
              startsAt: s.starts_at,
              endsAt: s.ends_at,
              returnStartsAt: r?.starts_at ?? null,
              returnEndsAt: r?.ends_at ?? null,
            },
          ]
        : [];
    }),
    claims: (claims.data ?? []).flatMap((c) => {
      const s = shiftById.get(c.shift_id);
      return s
        ? [
            {
              id: c.id,
              membershipId: c.membership_id,
              shiftId: c.shift_id,
              locationId: s.location_id,
              startsAt: s.starts_at,
              endsAt: s.ends_at,
            },
          ]
        : [];
    }),
  };
});

/**
 * The number on the menu's Approvals badge and the overview: one database call
 * (public.approvals_count, same gates and RLS as the inbox), not the whole inbox.
 * Null when the count could not be read, so callers never show a misleading 0.
 */
export const countApprovals = cache(async (ws: Workspace): Promise<number | null> => {
  if (!canApprove(ws)) return 0;
  const supabase = await createClient();
  // One more try after a statement timeout only (see retryAfterTimeout).
  const { data, error } = await retryAfterTimeout(() =>
    supabase.rpc("approvals_count", { p_org: ws.organisation.id }),
  );
  if (error) {
    partFailed("approvals count", error);
    return null;
  }
  return data ?? 0;
});
