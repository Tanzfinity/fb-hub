import { type NextRequest } from "next/server";
import { computeTabCounts } from "@/components/app-shell/tab-counts-server";

/**
 * Counts for the area tabs as JSON (`?h=<tab address>` once per tab). A plain GET so it never
 * waits in, or holds up, the page's one-at-a-time server action queue. The person's own Action
 * Centre items only (RLS as the signed-in user); `null` when they cannot be read.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string }> },
) {
  const { orgSlug } = await params;
  const hrefs = request.nextUrl.searchParams.getAll("h");
  const result = await computeTabCounts(orgSlug, hrefs);
  return Response.json(result, {
    status: result ? 200 : 400,
    headers: { "Cache-Control": "private, no-store" },
  });
}
