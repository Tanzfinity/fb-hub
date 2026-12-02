/**
 * Web Push public key (VAPID). Public by design: browsers need it to subscribe.
 * The matching private key exists only as a Supabase Edge Function secret.
 */
export const VAPID_PUBLIC_KEY =
  "BF1bmRHAK6tnfa5UX304evbZbmNEd-x39EEOs-s2vJZ3hF3su7CUcGITpPsCB5GPmDLAju3O-pntx4qpl3VCVjc";

/** Converts a base64url key into the bytes PushManager.subscribe() expects. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
