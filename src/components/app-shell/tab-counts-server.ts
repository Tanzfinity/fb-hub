import "server-only";

import { z } from "zod";
import { getWorkspace, type Workspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { getActionItems } from "@/components/action-centre/action-list";
import { countsFrom, type TabSource } from "./tab-counts";
import type { ShellBadges, ShellCountsAnswer } from "./shell-counts";
import { canApprove, countApprovals } from "@/components/approvals/approvals";
import { regulatoryBadgeCount, showsRegulatory } from "@/core/regulatory-badge";
import { createClient } from "@/lib/supabase/server";
import { OPEN_STATUSES } from "@/modules/rota/requests/logic";
import { inboxCount } from "@/core/inbox";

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
  badges: z.array(z.enum(["approvals", "regulatory", "inbox"])).max(3),
  items: z.boolean(),
});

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

/**
 * What the tab counts are worked out from: the person's own open items (the page's one Action
 * Centre read) and their own open requests. Null when the items cannot be read.
 */
export async function loadTabSource(ws: Workspace): Promise<TabSource | null> {
  const at = nowMs();
  const [rows, own] = await Promise.all([getActionItems(ws), ownOpenRequests(ws)]);
  if (!rows) return null;
  const base = `/app/${ws.organisation.slug}`;
  const items = rows.map((r) => ({
    link: `${base}${r.link}`,
    snoozed_until: r.snoozed_until,
    due_at: r.due_at,
    kind: r.kind,
  }));
  return { items, own, at };
}

/**
 * Counts for the area tabs: the signed-in person's own open Action Centre items (RLS as the
 * user) per tab address. "invalid" for a bad request; null when they cannot be read, so no tab
 * shows a wrong 0. Since 17/12/2026 it also gives the approvals and Regulatory badges asked
 * for (`badges`), each only when the person may see it and null when it cannot be read: the
 * shell no longer reads them on every page. `items` asks for the list itself, which the browser
 * counts every area from (22/12/2026).
 */
export async function computeTabCounts(
  orgSlug: string,
  hrefs: string[],
  badges: string[] = [],
  items = false,
): Promise<ShellCountsAnswer | "invalid" | null> {
  const parsed = TabsInput.safeParse({ orgSlug, hrefs, badges, items });
  if (!parsed.success) return "invalid";
  const ws = await getWorkspace(parsed.data.orgSlug);
  const base = `/app/${ws.organisation.slug}`;
  const wanted = new Set(parsed.data.badges);
  const approver = canApprove(ws);
  const needsApprovals = (wanted.has("approvals") || wanted.has("inbox")) && approver;
  const badgeCounts = Promise.all([
    needsApprovals ? countApprovals(ws).catch(() => null) : undefined,
    wanted.has("regulatory") && showsRegulatory(ws)
      ? regulatoryBadgeCount(ws).catch(() => null)
      : undefined,
  ]).then(([approvals, regulatory]) => {
    const out: ShellBadges = {};
    if (wanted.has("approvals") && approvals !== undefined) out.approvals = approvals;
    if (regulatory !== undefined) out.regulatory = regulatory;
    // My work (Phase A4): approvals plus unread notifications. The Action Centre is not read for
    // this badge (it is the heaviest read on the small database and would run every minute on
    // every open page); My work's "Needs me" tab lists those items instead.
    if (wanted.has("inbox"))
      out.inbox = inboxCount({
        ...(approver ? { approvals: approvals ?? null } : {}),
        // Read with the workspace (workspace_context): no extra query.
        unread: ws.unreadCount,
      });
    return out;
  });
  const { hrefs: tabs, items: list } = parsed.data;
  // Only badges asked: the Action Centre is not read at all.
  const [source, shown] = await Promise.all([
    tabs.length || list ? loadTabSource(ws) : { items: [], own: 0, at: 0 },
    badgeCounts,
  ]);
  if (!source) return null;
  const result: ShellCountsAnswer = countsFrom(source, tabs, base, nowMs());
  if (list) result.source = source;
  if (parsed.data.badges.length) result.badges = shown;
  return result;
}
