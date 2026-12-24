import "server-only";

import { z } from "zod";
import { getWorkspace } from "@/core/tenancy";
import { regulatoryBadgeCount, showsRegulatory } from "@/core/regulatory-badge";
import type { ShellBadges, ShellCountsAnswer } from "./shell-counts";

// Read by the GET route /app/[orgSlug]/tab-counts, not a server action: Next.js runs a page's
// server actions one at a time, so a slow count held up every save behind it (15/12/2026).
const Input = z.object({
  orgSlug: z.string().min(1).max(100),
  badges: z.array(z.string().max(30)).max(5),
});

/**
 * The Regulatory badge, only when the person may see it and null when it cannot be read.
 * "invalid" for a bad request. Pages opened before 24/12/2026 also ask here for tab counts, the
 * approvals and the My work badges: they get none, so they show no number until reloaded.
 */
export async function computeShellBadges(
  orgSlug: string,
  badges: string[],
): Promise<ShellCountsAnswer | "invalid"> {
  const parsed = Input.safeParse({ orgSlug, badges });
  if (!parsed.success) return "invalid";
  const out: ShellBadges = {};
  if (parsed.data.badges.includes("regulatory")) {
    const ws = await getWorkspace(parsed.data.orgSlug);
    if (showsRegulatory(ws)) out.regulatory = await regulatoryBadgeCount(ws).catch(() => null);
  }
  return { counts: {}, late: [], badges: out };
}
