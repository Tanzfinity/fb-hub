import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getSessionClaims } from "./auth";
import { mfaLevelFrom, type MfaLevel } from "./mfa-level";

export type { MfaLevel };

/**
 * Two-step sign-in state for this session. The current level is the session token's
 * `aal` claim (verified locally); whether the person has an authenticator app comes from
 * the Auth server (getUser), never from the cookie's copy of the user. The database
 * checks the same token's `aal` claim again.
 */
export const getMfaLevel = cache(async (): Promise<MfaLevel> => {
  const claims = await getSessionClaims();
  if (!claims) return { current: "aal1", next: "aal1" };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  // If the Auth server cannot be reached, the person is sent to Security, which offers
  // "verify" again when they have an app.
  if (error) console.error("getUser failed for the two-step sign-in check", error.code);
  return mfaLevelFrom(claims.aal, data.user?.factors);
});
