import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/core/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * An admin's two-step sign-in: "ok", "suggest" (no app yet, allowed in), "verify" or "required"
 * (no app, and the owner has made it compulsory: see 20270105100010_console_two_step.sql).
 * Null for anyone else, and on a database without that migration.
 */
export const consoleTwoStep = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("console_two_step");
  return data as "ok" | "suggest" | "verify" | "required" | null;
});

/**
 * Platform admin pages: signed in (with the two-step code, for an admin with an authenticator app)
 * and a platform admin, otherwise "Page not found". The database checks again.
 */
export async function requireAdmin(path = "/admin") {
  await requireUser(path);
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("am_platform_admin");
  if (!isAdmin) {
    if ((await consoleTwoStep()) === "required")
      redirect(`/account/security?next=${encodeURIComponent(path)}`);
    notFound();
  }
  return supabase;
}
