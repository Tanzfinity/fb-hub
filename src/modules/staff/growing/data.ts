import "server-only";
import { createClient } from "@/lib/supabase/server";
import { assertLoaded } from "@/lib/supabase/loaded";
import type { Growing } from "./types";

/** Not allowed, or nobody: an answer. Anything else is a read that failed, and is said as one. */
const ANSWERS = new Set(["42501", "P0002"]);

/** One person's goals, talks, figures and plan; null when the reader may not open them. */
export async function loadGrowing(membershipId: string): Promise<Growing | null> {
  const supabase = await createClient();
  const result = await supabase.rpc("hr_growing", { p_membership: membershipId });
  if (result.error && ANSWERS.has(result.error.code)) return null;
  assertLoaded(result);
  return result.data as unknown as Growing;
}
