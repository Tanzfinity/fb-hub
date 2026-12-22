import { type NextRequest } from "next/server";
import { computeTabCounts } from "@/components/app-shell/tab-counts-server";
import { tabCountsStatus } from "@/components/app-shell/tab-counts";

/**
 * The open items the area tabs are counted from (`?i=1`; or counts for `?h=<tab address>`, the form
 * before 22/12/2026, still sent by pages already open), plus the approvals and
 * Regulatory badges asked for with `?b=` (17/12/2026; only those the person may see). A plain GET so it never
 * waits in, or holds up, the page's one-at-a-time server action queue. The person's own Action
 * Centre items only (RLS as the signed-in user); `null` with 400 for a bad request, or with 503
 * when they cannot be read (for example a database timeout).
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const hrefs = request.nextUrl.searchParams.getAll("h");
  const items = request.nextUrl.searchParams.has("i");
  const badges = request.nextUrl.searchParams.getAll("b");
  const result = await computeTabCounts(orgSlug, hrefs, badges, items);
  return Response.json(result && result !== "invalid" ? result : null, {
    status: tabCountsStatus(result),
    headers: { "Cache-Control": "private, no-store" },
  });
}
