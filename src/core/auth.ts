import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { cameFromResetLink } from "./recovery-session";

/** isAnonymous: a "Try the demo" visitor (Supabase anonymous sign-in). */
export type SessionClaims = {
  id: string;
  email: string | null;
  isAnonymous: boolean;
  /** Authenticator assurance level: "aal2" once the person has passed two-step sign-in. */
  aal: "aal1" | "aal2";
  /** Opened by a password reset link within the last hour. */
  fromResetLink: boolean;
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
    fromResetLink: cameFromResetLink(claims.amr),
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

/**
 * True when the person has an authenticator app but this session has only passed the password.
 * The level is the token's signed `aal` claim; whether there is an app is the database's answer,
 * never the browser's copy of the account. One small database call, and none for a session that
 * has passed the code or a demo visitor. Workspace pages get the same answer with
 * workspace_context() (tenancy.ts) and do not call this.
 */
export const isTwoStepPending = cache(async (): Promise<boolean> => {
  const claims = await getSessionClaims();
  if (!claims || claims.aal === "aal2" || claims.isAnonymous) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_two_step_pending");
  // A database without the 05/01/2027 migration cannot say: as before.
  if (error?.code === "PGRST202") return false;
  if (error) throw new Error(`Two-step sign-in could not be checked (${error.code ?? "unknown"})`);
  return data === true;
});

export const verifyPath = (next: string) => `/verify?next=${encodeURIComponent(next)}`;

/** A session, whether or not the two-step code is still owed. Only for /verify. */
export async function requireSession(nextPath?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect(nextPath ? `/sign-in?next=${encodeURIComponent(nextPath)}` : "/sign-in");
  }
  return user;
}

/**
 * Redirects to sign-in when there is no session, and to the two-step code when it is still owed.
 * Use at the top of protected pages and actions outside a workspace.
 */
export async function requireUser(nextPath?: string): Promise<CurrentUser> {
  const [user, pending] = await Promise.all([requireSession(nextPath), isTwoStepPending()]);
  if (pending) redirect(verifyPath(nextPath ?? "/app"));
  return user;
}
