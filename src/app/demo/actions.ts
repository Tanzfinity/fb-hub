"use server";

import { createClient } from "@/lib/supabase/server";
import type { StartResult } from "./start";

/** The database was busy: out of time, waiting for a lock, a deadlock, or no free connection. */
const BUSY_CODES = [
  "57014",
  "55P03",
  "40P01",
  "53300",
  "PGRST000",
  "PGRST001",
  "PGRST002",
  "PGRST003",
];

/** Creates (or reuses) the visitor's demo workspace. Only works for anonymous sessions. */
export async function startDemo(): Promise<StartResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_demo");
  if (error || !data) {
    console.error("[demo] start failed", { code: error?.code });
    // No code: the answer never came from the database (a gateway error or a dropped connection).
    if (error && (!error.code || BUSY_CODES.includes(error.code))) return { error: "timeout" };
    return { error: error?.code === "P0001" ? "busy" : "unavailable" };
  }
  return { slug: data };
}
