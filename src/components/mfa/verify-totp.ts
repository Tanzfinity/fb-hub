import type { AuthError, SupabaseClient } from "@supabase/supabase-js";

/**
 * Checks a code from the authenticator app. Supabase refuses a check that
 * arrives from a different IP address than its challenge (a phone switching
 * between Wi-Fi and mobile data, or a network proxy), so that case is retried
 * with a fresh challenge. The same code stays valid for its 30-second window.
 */
export async function verifyTotp(
  supabase: SupabaseClient,
  factorId: string,
  code: string,
): Promise<AuthError | null> {
  let last: AuthError | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (!error) return null;
    last = error;
    if (error.code !== "mfa_ip_address_mismatch") break;
  }
  return last;
}

/** Checks a code against each of the person's devices, stopping when one accepts it or the check itself fails. */
export async function verifyAnyTotp(supabase: SupabaseClient, factorIds: string[], code: string) {
  let last: AuthError | null = null;
  for (const id of factorIds) {
    last = await verifyTotp(supabase, id, code);
    if (last?.code !== "mfa_verification_failed") break;
  }
  return last;
}
