import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/core/auth";
import { createClient } from "@/lib/supabase/server";

/** Platform admin pages: signed in and a platform admin, otherwise "Page not found". The database checks again. */
export async function requireAdmin(path = "/admin") {
  await requireUser(path);
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("am_platform_admin");
  if (!isAdmin) notFound();
  return supabase;
}
