"use client";

import { createClient } from "@supabase/supabase-js";

/**
 * Checks the signed-in person's password again, before something a borrowed session must not do.
 * It signs in on the side, keeping nothing in the browser, and ends that extra session at once;
 * the person's own session is not touched. Returns Supabase's error, or null when it is right.
 *
 * This stops someone at an unlocked device using our pages. It cannot stop someone who already
 * holds the session token and calls Supabase directly: that needs the project's own "require
 * current password" setting.
 */
export async function checkPassword(email: string, password: string) {
  const aside = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "fbhub-password-check",
      },
    },
  );
  const { error } = await aside.auth.signInWithPassword({ email, password });
  if (error) return error;
  await aside.auth.signOut({ scope: "local" });
  return null;
}
