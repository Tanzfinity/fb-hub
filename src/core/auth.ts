import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/** isAnonymous: a "Try the demo" visitor (Supabase anonymous sign-in). */
export type SessionClaims = {
  id: string;
  email: string | null;
  isAnonymous: boolean;
  /** Authenticator assurance level: "aal2" once the person has passed two-step sign-in. */
  aal: "aal1" | "aal2";
};

export type CurrentUser = SessionClaims & {
  fullName: string | null;
};

/**
 * The signed-in user's identity from their session token, verified locally
 * against the project's public signing key (ES256, cached JWKS). No network
 * call per request; the database (RLS) trusts the same token. Deduplicated per
 * request.
 */
export const getSessionClaims = cache(async (): Promise<SessionClaims | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return {
    id: claims.sub,
    email: typeof claims.email === "string" && claims.email ? claims.email : null,
    isAnonymous: Boolean(claims.is_anonymous),
    aal: claims.aal === "aal2" ? "aal2" : "aal1",
  };
});

/** Returns the signed-in user (identity plus display name), or null. Deduplicated per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const claims = await getSessionClaims();
  if (!claims) return null;
  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, preferred_name")
    .eq("id", claims.id)
    .maybeSingle();
  return {
    ...claims,
    fullName: profile?.preferred_name ?? profile?.full_name ?? null,
  };
});

/** Redirects to sign-in when there is no session. Use at the top of protected pages and actions. */
export async function requireUser(nextPath?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect(nextPath ? `/sign-in?next=${encodeURIComponent(nextPath)}` : "/sign-in");
  }
  return user;
}
