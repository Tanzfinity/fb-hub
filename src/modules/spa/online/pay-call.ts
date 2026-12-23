import "server-only";
import { publicEnv } from "@/lib/env";
import { siteOrigin } from "@/lib/site-origin";
import { isStripePage } from "./settings";

export type PayAnswer = { url?: string; ready?: true; ok?: true };

/**
 * Asks the spa-pay Edge Function, the only code that talks to Stripe. `path` is where Stripe sends
 * the person back to. Null when it could not be reached or refused.
 */
export async function callSpaPay(
  body:
    | { action: "connect"; ticket: string }
    | { action: "start" | "check"; token: string }
    | { action: "run"; payment: string },
  path?: string,
): Promise<PayAnswer | null> {
  try {
    const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/spa-pay`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, back: path && `${await siteOrigin()}${path}` }),
      cache: "no-store",
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) return null;
    const answer = (await res.json()) as PayAnswer;
    return answer.ok || answer.ready || isStripePage(answer.url) ? answer : null;
  } catch {
    return null;
  }
}
