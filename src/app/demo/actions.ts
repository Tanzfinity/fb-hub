"use server";

import { createClient } from "@/lib/supabase/server";

/** Creates (or reuses) the visitor's demo workspace. Only works for anonymous sessions. */
export async function startDemo(): Promise<{ slug?: string; error?: "unavailable" | "busy" }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_demo");
  if (error || !data) {
    console.error("[demo] start failed", { code: error?.code });
    return { error: error?.code === "P0001" ? "busy" : "unavailable" };
  }
  return { slug: data };
}
