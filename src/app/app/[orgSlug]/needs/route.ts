import { loadNeeds } from "@/components/app-shell/needs-server";

/**
 * What needs the signed-in person's attention, with the count for each page of their menu, as
 * JSON (NeedsResult). Read by the browser after the page shows, so a slow or failed Action
 * Centre never holds up a page. A plain GET, outside the server action queue. 503 with
 * `{ ok: false }` when it could not be read.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ orgSlug: string }> }) {
  const { orgSlug } = await params;
  const result = await loadNeeds(orgSlug);
  return Response.json(result, {
    status: result.ok ? 200 : 503,
    headers: { "Cache-Control": "private, no-store" },
  });
}
