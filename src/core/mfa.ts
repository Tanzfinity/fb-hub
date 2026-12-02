import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type MfaLevel = {
  /** "aal2" once this session has passed two-step sign-in. */
  current: "aal1" | "aal2";
  /** "aal2" when the person has a verified authenticator app. */
  next: "aal1" | "aal2";
};

/**
 * Two-step sign-in state for this session (read from the session token; no
 * network call). The database checks the same token's `aal` claim again.
 */
export const getMfaLevel = cache(async (): Promise<MfaLevel> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return {
    current: data?.currentLevel === "aal2" ? "aal2" : "aal1",
    next: data?.nextLevel === "aal2" ? "aal2" : "aal1",
  };
});
