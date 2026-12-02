import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { can, type Workspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";

export type Approvals = {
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
    authorId: string;
    submittedAt: string;
  }[];
  issues: {
    id: string;
    title: string;
    severity: string;
    locationId: string;
    reportedAt: string;
  }[];
};

/** Whether this person decides anything the inbox shows (permissions only). */
export function canApprove(ws: Workspace) {
  const m = ws.enabledModules;
  return (
    (m.has("sop_library") && can(ws, "sops.approve")) ||
    (m.has("handovers") && can(ws, "handovers.acknowledge")) ||
    (m.has("incidents") && can(ws, "incidents.manage"))
  );
}

/**
 * Everything waiting on a decision from this person: procedures to approve,
 * handovers to acknowledge and issues nobody owns yet. Every query runs under
 * the person's own RLS, so property and department scoping apply.
 */
export const getApprovals = cache(async (ws: Workspace): Promise<Approvals> => {
  const supabase = await createClient();
  const m = ws.enabledModules;
  const org = ws.organisation.id;
  const since = new Date(nowMs() - 48 * 3600 * 1000).toISOString();

  const [sops, handovers, issues] = await Promise.all([
    m.has("sop_library") && can(ws, "sops.approve")
      ? supabase
          .from("sop_versions")
          .select("id, document_id, version_no, change_summary, submitted_by, submitted_at")
          .eq("organisation_id", org)
          .eq("status", "in_review")
          .order("submitted_at", { ascending: true })
          .limit(50)
      : Promise.resolve({ data: [] as never[] }),
    m.has("handovers") && can(ws, "handovers.acknowledge")
      ? supabase
          .from("handovers")
          .select("id, shift_label, location_id, author_id, submitted_at")
          .eq("organisation_id", org)
          .is("acknowledged_at", null)
          .neq("author_id", ws.user.id)
          .gte("submitted_at", since)
          .order("submitted_at", { ascending: true })
          .limit(50)
      : Promise.resolve({ data: [] as never[] }),
    m.has("incidents") && can(ws, "incidents.manage")
      ? supabase
          .from("incident_reports")
          .select("id, title, severity, location_id, reported_at")
          .eq("organisation_id", org)
          .is("assigned_to", null)
          .neq("status", "resolved")
          .order("reported_at", { ascending: true })
          .limit(50)
      : Promise.resolve({ data: [] as never[] }),
  ]);

  const docIds = [...new Set((sops.data ?? []).map((v) => v.document_id))];
  const { data: docs } = docIds.length
    ? await supabase.from("sop_documents").select("id, title").in("id", docIds)
    : { data: [] as { id: string; title: string }[] };
  const titles = new Map((docs ?? []).map((d) => [d.id, d.title]));

  return {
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
  };
});

export async function countApprovals(ws: Workspace) {
  if (!canApprove(ws)) return 0;
  const a = await getApprovals(ws);
  return a.sops.length + a.handovers.length + a.issues.length;
}
