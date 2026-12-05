import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { LEGAL_VERSION } from "@/legal/version";

/**
 * True when the signed-in person has accepted the current acceptable use policy
 * (for any business, or for themselves). Demo (anonymous) sessions are never asked.
 * A failed lookup counts as accepted, so a database hiccup never locks people out.
 */
export const hasAcceptedAcceptableUse = cache(
  async (userId: string, isAnonymous: boolean): Promise<boolean> => {
    if (isAnonymous) return true;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("legal_acceptances")
      .select("id")
      .eq("user_id", userId)
      .eq("document", "acceptable-use-policy")
      .eq("version", LEGAL_VERSION)
      .limit(1);
    if (error) {
      console.error("[legal] acceptance lookup failed", { code: error.code });
      return true;
    }
    return (data ?? []).length > 0;
  },
);
