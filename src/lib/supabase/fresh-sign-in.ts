"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/**
 * Signs in again on the side with the person's own password and does one thing with that new
 * session, then ends it. The database can then see that the password was typed just now. It goes
 * from the browser straight to Supabase, as every sign-in does (`browser-auth.ts`), and nothing is
 * kept in the browser. The person's own session is not touched.
 */
export async function withFreshSignIn<T>(
  email: string,
  password: string,
  run: (db: SupabaseClient<Database>) => PromiseLike<T>,
): Promise<{ problem: { code?: string } } | { done: T }> {
  const aside = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "fbhub-fresh-sign-in",
      },
    },
  );
  const { error } = await aside.auth.signInWithPassword({ email, password });
  if (error) return { problem: { code: error.code } };
  try {
    return { done: await run(aside) };
  } finally {
    await aside.auth.signOut({ scope: "local" });
  }
}
