import "server-only";
import { createClient } from "@supabase/supabase-js";
import { cache } from "react";
import { publicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { slugSchema } from "./schemas";
import type { PublicMenu } from "./types";

/**
 * A client with no cookies and no session: whoever opens the booking screen is an ordinary
 * visitor to the database, even a signed-in member of staff. Row Level Security gives such a
 * visitor no table at all, only the spa_public_* functions.
 */
export const visitorClient = () =>
  createClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );

/** Null when the spa is not taking online bookings (the reason is never given away). */
export const publicMenu = cache(async (slug: string): Promise<PublicMenu | null> => {
  if (!slugSchema.safeParse(slug).success) return null;
  const { data, error } = await visitorClient().rpc("spa_public_menu", { p_slug: slug });
  if (error) throw new Error(`spa_public_menu failed (${error.code})`);
  return data as PublicMenu | null;
});
