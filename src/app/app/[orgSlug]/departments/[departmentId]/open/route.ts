import { type NextRequest } from "next/server";
import { setCurrentProperty } from "@/core/property-actions";
import { SLUG_PATTERN } from "@/core/schemas";
import { safeTarget } from "../../_lib/property-link";

/**
 * `?at=<property>&to=<page>`: chooses the property as the header's selector does, then goes on.
 * Used by links on the home of a department at another property. The choice is saved only for a
 * click on this site (never from another site or a prefetch), and `setCurrentProperty` checks
 * that the person is signed in and may use the property. `to` must be a page of this business.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; departmentId: string }> },
) {
  const { orgSlug } = await params;
  if (!SLUG_PATTERN.test(orgSlug)) return new Response(null, { status: 404 });
  const base = `/app/${orgSlug}`;
  const query = request.nextUrl.searchParams;
  const h = request.headers;
  const clicked =
    h.get("sec-fetch-site") === "same-origin" &&
    !h.has("next-router-prefetch") &&
    !`${h.get("sec-purpose") ?? ""}${h.get("purpose") ?? ""}`.includes("prefetch");
  if (clicked) {
    const choice = new FormData();
    choice.set("orgSlug", orgSlug);
    choice.set("propertyId", query.get("at") ?? "");
    // "all" is the overview's own choice, not a property.
    if (query.get("at") !== "all") await setCurrentProperty(choice);
  }
  return new Response(null, {
    status: 303,
    headers: { Location: safeTarget(base, query.get("to")) ?? base, "Cache-Control": "no-store" },
  });
}
