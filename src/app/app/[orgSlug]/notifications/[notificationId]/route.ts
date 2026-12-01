import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/core/schemas";

/** Marks a notification as read, then opens what it points to (internal links only). */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orgSlug: string; notificationId: string }> },
) {
  const { orgSlug, notificationId } = await params;
  const fallback = new URL(`/app/${orgSlug}/notifications`, request.url);
  if (!uuidSchema.safeParse(notificationId).success) return NextResponse.redirect(fallback);

  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId)
    .select("link")
    .maybeSingle();

  const link = data?.link;
  const safe = link && link.startsWith(`/app/${orgSlug}/`) && !link.includes("//") ? link : null;
  return NextResponse.redirect(safe ? new URL(safe, request.url) : fallback);
}
