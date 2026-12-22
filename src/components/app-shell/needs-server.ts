import "server-only";

import { getTranslations } from "next-intl/server";
import { actionDetail, getActionItemsOnce } from "@/components/action-centre/action-list";
import { getWorkspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { buildNavItems } from "./nav-items";
import type { NeedsResult } from "./needs-store";
import { ownOpenRequests } from "./tab-counts-server";
import { lateTabs, tabCounts } from "./tab-counts";

/**
 * The signed-in person's own open items (RLS as the user) and the count for each page of their
 * menu, from one Action Centre read with no second try: the page is already on screen and offers
 * "Try again" itself. `{ ok: false }` when it cannot be read.
 */
export async function loadNeeds(orgSlug: string): Promise<NeedsResult> {
  const ws = await getWorkspace(orgSlug);
  const base = `/app/${ws.organisation.slug}`;
  const [rows, t, menu, own] = await Promise.all([
    getActionItemsOnce(ws),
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
  // Not known: no count at all, rather than one that is too low.
  if (own === null) delete counts[requests];
  else if (own && hrefs.includes(requests)) counts[requests] = (counts[requests] ?? 0) + own;
  return { ok: true, items, counts, late: lateTabs(items, hrefs, now) };
}
