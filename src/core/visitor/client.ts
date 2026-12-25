import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

/**
 * A client with no cookies and no session: whoever opens a business's public form is an ordinary
 * visitor to the database, even a signed-in member of staff. Row Level Security gives such a
 * visitor no table at all, only the *_public_* functions.
 */
export const visitorClient = () =>
  createClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
