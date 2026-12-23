// Taventra Hub · the only code that talks to Stripe (used by the spa-pay Edge Function and tests).
// Plain fetch, no package. Test mode only until live mode is approved by the owner.

const API = "https://api.stripe.com";
/** Fixed, so that a change at Stripe never changes what we receive. */
const VERSION = "2026-12-16.endive";
const TIMEOUT_MS = 15_000;
const TOLERANCE_SECONDS = 300;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const isTestKey = (key: string | undefined): key is string =>
  typeof key === "string" && /^sk_test_[A-Za-z0-9]+$/.test(key);

/** Stripe said no. Holds its codes only: its messages can repeat what a person typed. */
export class StripeError extends Error {
  constructor(
    readonly status: number,
    readonly type: string,
    readonly code: string,
  ) {
    super("stripe");
  }
}

export type StripeCall = {
  form?: Record<string, string>;
  /** The business's own account, for anything about a guest. */
  account?: string;
  /** Required on every write: a repeat gives the first answer again. */
  idempotencyKey?: string;
};

export async function stripe<T>(
  deps: { stripeKey: string; fetch: Fetch },
  method: "GET" | "POST",
  path: string,
  call: StripeCall = {},
): Promise<T> {
  if (!isTestKey(deps.stripeKey)) throw new Error("not a test key");
  const headers: Record<string, string> = {
    Authorization: `Bearer ${deps.stripeKey}`,
    "Stripe-Version": VERSION,
  };
  if (call.account) headers["Stripe-Account"] = call.account;
  if (call.idempotencyKey) headers["Idempotency-Key"] = call.idempotencyKey;
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  const res = await deps.fetch(API + path, {
    method,
    headers,
    body: method === "POST" ? new URLSearchParams(call.form ?? {}).toString() : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: { type?: unknown; code?: unknown; decline_code?: unknown };
  };
  if (!res.ok) {
    const e = body.error;
    throw new StripeError(
      res.status,
      String(e?.type ?? "unknown").slice(0, 60),
      String(e?.decline_code ?? e?.code ?? "").slice(0, 60),
    );
  }
  return body as T;
}

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Same time whatever differs, so the right signature cannot be found letter by letter. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Checks a Stripe-Signature header against the body exactly as it arrived. */
export async function signedByStripe(
  body: string,
  header: string,
  secret: string,
  nowSeconds: number,
): Promise<boolean> {
  const parts = header.split(",").map((p) => {
    const at = p.indexOf("=");
    return [p.slice(0, at).trim(), p.slice(at + 1).trim()] as const;
  });
  const time = parts.find(([k]) => k === "t")?.[1] ?? "";
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!/^[0-9]{9,11}$/.test(time) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - Number(time)) > TOLERANCE_SECONDS) return false;
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = hex(await crypto.subtle.sign("HMAC", key, text.encode(`${time}.${body}`)));
  return signatures.map((s) => sameText(s, expected)).includes(true);
}
