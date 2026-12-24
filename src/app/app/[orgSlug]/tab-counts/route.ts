import { type NextRequest } from "next/server";
import { computeShellBadges } from "@/components/app-shell/tab-counts-server";
import { tabCountsStatus } from "@/components/app-shell/tab-counts";

/**
 * The Regulatory badge (`?b=regulatory`; only for those who may see it). A plain GET so it never
 * waits in, or holds up, the page's one-at-a-time server action queue. Pages opened before
 * 24/12/2026 ask for more here and get empty counts. The person's work list is GET /needs.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const result = await computeShellBadges(orgSlug, request.nextUrl.searchParams.getAll("b"));
  return Response.json(result !== "invalid" ? result : null, {
    status: tabCountsStatus(result),
    headers: { "Cache-Control": "private, no-store" },
  });
}
