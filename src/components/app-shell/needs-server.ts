import "server-only";

import { getTranslations } from "next-intl/server";
import {
  actionDetail,
  getActionItems,
  getActionItemsOnce,
} from "@/components/action-centre/action-list";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { afterOtherCalls, createClient } from "@/lib/supabase/server";
import { OPEN_STATUSES } from "@/modules/rota/requests/logic";
import { buildNavItems } from "./nav-items";
import type { NeedsResult } from "./needs-store";
import { countsFrom } from "./tab-counts";

/**
 * The signed-in person's own open items (RLS as the user) and the count for each page of their
 * menu, from one Action Centre read with no second try: the page is already on screen and offers
 * "Try again" itself. `{ ok: false }` when it cannot be read.
 */
export async function loadNeeds(orgSlug: string): Promise<NeedsResult & { readAt: number }> {
  return needsFrom(await getWorkspace(orgSlug), getActionItemsOnce);
}

/**
 * The same, from the list the page itself has read (request-cached: no second read of it). It is
 * the heaviest read on the small database, so the page's light ones go first.
 */
export function needsOfPage(ws: Workspace): Promise<NeedsResult & { readAt: number }> {
  return needsFrom(ws, async (w) => {
    await afterOtherCalls();
    return getActionItems(w);
  });
}

async function needsFrom(
  ws: Workspace,
  read: typeof getActionItems,
): Promise<NeedsResult & { readAt: number }> {
  const readAt = nowMs();
  const base = `/app/${ws.organisation.slug}`;
  const [rows, t, menu, own] = await Promise.all([
    read(ws),
    getTranslations("actionCentre"),
    buildNavItems(ws),
    ownOpenRequests(ws),
  ]);
  if (!rows) return { ok: false, readAt };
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
  return { ok: true, readAt, items, ...countsFrom({ items, own }, hrefs, base, nowMs()) };
}

/**
 * The person's own leave requests still open (a light count, RLS as the user), for the
 * "Requests" tab. Null when it cannot be read: the tab then shows no count.
 */
export async function ownOpenRequests(ws: Workspace): Promise<number | null> {
  if (!ws.membershipId) return 0;
  const { count, error } = await (
    await createClient()
  )
    .from("leave_requests")
    .select("id", { count: "exact", head: true })
    .eq("organisation_id", ws.organisation.id)
    .eq("membership_id", ws.membershipId)
    .in("status", [...OPEN_STATUSES]);
  return error ? null : (count ?? 0);
}
