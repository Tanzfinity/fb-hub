import "server-only";

import { getTranslations } from "next-intl/server";
import { actionDetail } from "@/components/action-centre/action-list";
import type { ActionItem } from "@/core/action-centre";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { fetchAll } from "@/lib/supabase/fetch-all";
import { createClient } from "@/lib/supabase/server";
import { buildNavItems } from "./nav-items";
import type { NeedsResult } from "./needs-store";
import { ownOpenRequests } from "./tab-counts-server";
import { lateTabs, tabCounts } from "./tab-counts";

/**
 * The Action Centre read once, with no second try after a timeout: the page is already on
 * screen and offers "Try again" itself. Same rows and order as `getActionItems`.
 */
async function readOnce(ws: Workspace): Promise<ActionItem[] | null> {
  const supabase = await createClient();
  const { data, error } = await fetchAll((from, to) =>
    supabase
      .rpc("action_centre", { p_org: ws.organisation.id })
      .order("severity")
      .order("escalated", { ascending: false })
      .order("due_at", { nullsFirst: false })
      .order("kind")
      .order("ref_id")
      .range(from, to),
  );
  if (error) {
    console.error("action_centre failed", error.code, error.message);
    return null;
  }
  return data ?? [];
}

/**
 * The signed-in person's own open items (RLS as the user) and the count for each page of their
 * menu, from one Action Centre read. `{ ok: false }` when it cannot be read.
 */
export async function loadNeeds(orgSlug: string): Promise<NeedsResult> {
  const ws = await getWorkspace(orgSlug);
  const base = `/app/${ws.organisation.slug}`;
  const [rows, t, menu, own] = await Promise.all([
    readOnce(ws),
    getTranslations("actionCentre"),
    buildNavItems(ws),
    ownOpenRequests(ws),
  ]);
  if (!rows) return { ok: false };
  const items = rows.map((r) => ({
    kind: r.kind,
    ref_id: r.ref_id,
    title: r.title,
    detail: actionDetail(r, t) ?? "",
    link: `${base}${r.link}`,
    severity: r.severity,
    escalated: r.escalated,
    due_at: r.due_at,
    snoozed_until: r.snoozed_until,
    location_id: r.location_id,
    owner_name: r.owner_name,
  }));
  const hrefs = menu.map((i) => i.href).filter((h) => h !== base);
  const now = nowMs();
  const counts = tabCounts(items, hrefs, now);
  const requests = `${base}/requests`;
  if (own && hrefs.includes(requests)) counts[requests] = (counts[requests] ?? 0) + own;
  return { ok: true, items, counts, late: lateTabs(items, hrefs, now) };
}
