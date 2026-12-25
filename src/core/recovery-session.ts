/** As long as the link itself: someone who stays signed in for weeks is asked again. */
const RESET_WINDOW_SECONDS = 60 * 60;

/**
 * Whether this session was opened by a password reset link a moment ago, from the signed token's
 * `amr` claim (how and when the person signed in). Supabase Auth writes "recovery" for the link
 * this app sends, and "otp" for one that carries a token hash. An ordinary sign-in is "password".
 */
export function cameFromResetLink(amr: unknown, nowSeconds = Date.now() / 1000): boolean {
  if (!Array.isArray(amr)) return false;
  const entries = amr as { method?: unknown; timestamp?: unknown }[];
  if (entries.some((e) => e?.method === "password")) return false;
  return entries.some(
    (e) =>
      (e?.method === "recovery" || e?.method === "otp") &&
      typeof e.timestamp === "number" &&
      nowSeconds - e.timestamp < RESET_WINDOW_SECONDS,
  );
}
