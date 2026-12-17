import "server-only";

import { z } from "zod";
import { getWorkspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { getActionItems } from "@/components/action-centre/action-list";
import { lateTabs, tabCounts } from "./tab-counts";
import type { ShellBadges, ShellCountsAnswer } from "./shell-counts";
import { canApprove, countApprovals } from "@/components/approvals/approvals";
import { regulatoryBadgeCount, showsRegulatory } from "@/core/regulatory-badge";
import { createClient } from "@/lib/supabase/server";
import { OPEN_STATUSES } from "@/modules/rota/requests/logic";

// Read by the GET route /app/[orgSlug]/tab-counts, not a server action: Next.js runs a page's
// server actions one at a time, so a slow count held up every save behind it (15/12/2026).
const TabsInput = z.object({
  orgSlug: z.string().min(1).max(100),
  hrefs: z
    .array(
      z
        .string()
        .regex(/^\/app\/[^?#\s]+$/)
        .max(200),
    )
    .max(20),
  badges: z.array(z.enum(["approvals", "regulatory"])).max(2),
});

/**
 * Counts for the area tabs: the signed-in person's own open Action Centre items (RLS as the
 * user) per tab address. "invalid" for a bad request; null when they cannot be read, so no tab
 * shows a wrong 0. Since 17/12/2026 it also gives the approvals and Regulatory badges asked
 * for (`badges`), each only when the person may see it and null when it cannot be read: the
 * shell no longer reads them on every page.
 */
export async function computeTabCounts(
  orgSlug: string,
  hrefs: string[],
  badges: string[] = [],
): Promise<ShellCountsAnswer | "invalid" | null> {
  const parsed = TabsInput.safeParse({ orgSlug, hrefs, badges });
  if (!parsed.success) return "invalid";
  const ws = await getWorkspace(parsed.data.orgSlug);
  const base = `/app/${ws.organisation.slug}`;
  // "Requests": the person's own leave requests still open (a light count, RLS as the user).
  const requestsHref = `${base}/requests`;
  const mine =
    parsed.data.hrefs.includes(requestsHref) && ws.membershipId
      ? (await createClient())
          .from("leave_requests")
          .select("id", { count: "exact", head: true })
          .eq("organisation_id", ws.organisation.id)
          .eq("membership_id", ws.membershipId)
          .in("status", [...OPEN_STATUSES])
      : null;
  const wanted = new Set(parsed.data.badges);
  const badgeCounts = Promise.all([
    wanted.has("approvals") && canApprove(ws) ? countApprovals(ws).catch(() => null) : undefined,
    wanted.has("regulatory") && showsRegulatory(ws)
      ? regulatoryBadgeCount(ws).catch(() => null)
      : undefined,
  ]).then(([approvals, regulatory]) => {
    const out: ShellBadges = {};
    if (approvals !== undefined) out.approvals = approvals;
    if (regulatory !== undefined) out.regulatory = regulatory;
    return out;
  });
  // No tab asked (only badges): the Action Centre is not read at all.
  const [rows, own, shown] = await Promise.all([
    parsed.data.hrefs.length ? getActionItems(ws) : [],
    mine,
    badgeCounts,
  ]);
  if (!rows) return null;
  const items = rows.map((r) => ({
    link: `${base}${r.link}`,
    snoozed_until: r.snoozed_until,
    due_at: r.due_at,
    kind: r.kind,
  }));
  const now = nowMs();
  const counts = tabCounts(items, parsed.data.hrefs, now);
  if (own && !own.error && own.count)
    counts[requestsHref] = (counts[requestsHref] ?? 0) + own.count;
  const result: ShellCountsAnswer = { counts, late: lateTabs(items, parsed.data.hrefs, now) };
  if (parsed.data.badges.length) result.badges = shown;
  return result;
}
