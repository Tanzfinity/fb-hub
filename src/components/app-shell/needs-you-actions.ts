"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { getWorkspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { actionDetail, getActionItems } from "@/components/action-centre/action-list";
import { HEADER_AREA_ORDER } from "./header-areas";
import type { NeedsYouItem } from "./header-menu-state";
import { itemsForArea, type NeedsYouKey } from "./needs-you";
import { lateTabs, tabCounts, type TabCountsResult } from "./tab-counts";
import { createClient } from "@/lib/supabase/server";
import { OPEN_STATUSES } from "@/modules/rota/requests/logic";

const KEYS: ReadonlySet<string> = new Set<string>([...HEADER_AREA_ORDER, "regulatory"]);
const Input = z.object({
  orgSlug: z.string().min(1).max(100),
  area: z.custom<NeedsYouKey>((v) => typeof v === "string" && KEYS.has(v)),
});

/**
 * The "Needs you" items for one header dropdown, read when it first opens. It reads the signed-in
 * person's own Action Centre (RLS as the user), so it shows only what they could already see
 * there. `{ ok: false }` when it cannot be loaded, so the menu never says "nothing needs you" by
 * mistake.
 */
export async function loadNeedsYou(
  orgSlug: string,
  area: NeedsYouKey,
): Promise<{ ok: true; items: NeedsYouItem[] } | { ok: false }> {
  const parsed = Input.safeParse({ orgSlug, area });
  if (!parsed.success) return { ok: false };
  const ws = await getWorkspace(parsed.data.orgSlug);
  const [rows, t] = await Promise.all([getActionItems(ws), getTranslations("actionCentre")]);
  if (!rows) return { ok: false };
  const base = `/app/${ws.organisation.slug}`;
  const worded = rows.map((r) => ({
    ...r,
    link: `${base}${r.link}`,
    detail: actionDetail(r, t) ?? "",
  }));
  return { ok: true, items: itemsForArea(worded, parsed.data.area, nowMs()) };
}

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
});

/**
 * Counts for the area tabs: the signed-in person's own open Action Centre items (RLS as the
 * user) per tab address. Null when they cannot be read, so no tab shows a wrong 0.
 */
export async function loadTabCounts(
  orgSlug: string,
  hrefs: string[],
): Promise<TabCountsResult | null> {
  const parsed = TabsInput.safeParse({ orgSlug, hrefs });
  if (!parsed.success) return null;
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
  const [rows, own] = await Promise.all([getActionItems(ws), mine]);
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
  return { counts, late: lateTabs(items, parsed.data.hrefs, now) };
}
