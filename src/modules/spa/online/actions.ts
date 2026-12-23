"use server";

// Called by website visitors: no sign-in and no session. Every rule and limit is in the database
// functions, because anyone can call those directly.
import type { AccessChallenge } from "@/lib/proof-of-work";
import { visitorClient } from "./data";
import { callSpaPay } from "./pay-call";
import { errorFrom, quoteSchema, requestSchema, timesSchema, tokenSchema } from "./schemas";
import type { Booked, GuestBooking, Outcome, Quote } from "./types";

const failed = (what: string, error: { code?: string; message?: string }) => {
  const word = errorFrom(error);
  if (word === "generic") console.error(`[spa-online] ${what} failed`, { code: error.code });
  return { ok: false, error: word } as const;
};

export async function timesAction(input: {
  slug: string;
  key: string;
  party: number;
  on: string;
}): Promise<Outcome<{ times: string[] }>> {
  const parsed = timesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { slug, key, party, on } = parsed.data;
  const { data, error } = await visitorClient().rpc("spa_public_times", {
    p_slug: slug,
    p_on: on,
    p_key: key,
    p_party: party,
  });
  return error ? failed("times", error) : { ok: true, times: data ?? [] };
}

/** The amounts and the words a guest has to agree to, or mode "none". */
export async function quoteAction(input: {
  slug: string;
  key: string;
  party: number;
}): Promise<Outcome<{ quote: Quote }>> {
  const parsed = quoteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { slug, key, party } = parsed.data;
  const { data, error } = await visitorClient().rpc("spa_public_quote", {
    p_slug: slug,
    p_key: key,
    p_party: party,
  });
  return error ? failed("quote", error) : { ok: true, quote: data as Quote };
}

/** The address of Stripe's page for a time held under this private link. */
export async function startAction(token: string): Promise<Outcome<{ url: string }>> {
  if (!tokenSchema.safeParse(token).success) return { ok: false, error: "payment" };
  const answer = await callSpaPay({ action: "start", token }, "/book/manage");
  return answer?.url ? { ok: true, url: answer.url } : { ok: false, error: "payment" };
}

/** Has Stripe asked how this guest's page ended. The booking itself is then read as usual. */
export async function checkAction(token: string): Promise<void> {
  if (tokenSchema.safeParse(token).success) await callSpaPay({ action: "check", token });
}

export async function challengeAction(): Promise<Outcome<{ challenge: AccessChallenge }>> {
  const { data, error } = await visitorClient().rpc("spa_public_challenge");
  return error ? failed("challenge", error) : { ok: true, challenge: data as AccessChallenge };
}

export async function requestAction(input: unknown): Promise<Outcome<{ booked: Booked }>> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const d = parsed.data;
  const { data, error } = await visitorClient().rpc("spa_public_request", {
    p_slug: d.slug,
    p_payload: {
      key: d.key,
      party: d.party,
      starts_at: d.startsAt,
      total_pence: d.totalPence,
      name: d.name,
      email: d.email,
      phone: d.phone,
      ...(d.agreedTerms ? { agreed_pence: d.agreedPence, agreed_terms: d.agreedTerms } : {}),
    },
    p_challenge: d.challenge,
    p_signature: d.signature,
    p_solution: d.solution,
  });
  if (error) return failed("request", error);
  // a refusal comes back as an answer, so that the spent form check is kept
  const answer = data as Booked | { error: string };
  return "error" in answer
    ? failed("request", { code: answer.error })
    : { ok: true, booked: answer };
}

export async function viewAction(
  token: string,
): Promise<Outcome<{ booking: GuestBooking | null }>> {
  if (!tokenSchema.safeParse(token).success) return { ok: true, booking: null };
  const { data, error } = await visitorClient().rpc("spa_public_view", { p_token: token });
  return error ? failed("view", error) : { ok: true, booking: data as GuestBooking | null };
}

export async function cancelAction(token: string): Promise<Outcome<object>> {
  if (!tokenSchema.safeParse(token).success) return { ok: false, error: "closed" };
  const { error } = await visitorClient().rpc("spa_public_cancel", { p_token: token });
  // SP409 here means the notice has passed or the guest has arrived, not a price
  if (error?.code === "SP409") return { ok: false, error: "late" };
  return error ? failed("cancel", error) : { ok: true };
}
