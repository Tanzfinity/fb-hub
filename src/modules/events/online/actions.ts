"use server";

// Called by website visitors: no sign-in and no session. Every rule and limit is in the database
// functions, because anyone can call those directly.
import { visitorClient } from "@/core/visitor/client";
import type { AccessChallenge } from "@/lib/proof-of-work";
import { enquireSchema, errorFrom } from "./schemas";
import type { Outcome } from "./types";

const failed = (what: string, error: { code?: string; message?: string }) => {
  const word = errorFrom(error);
  if (word === "generic") console.error(`[events-online] ${what} failed`, { code: error.code });
  return { ok: false, error: word } as const;
};

export async function challengeAction(): Promise<Outcome<{ challenge: AccessChallenge }>> {
  const { data, error } = await visitorClient().rpc("ev_public_challenge");
  return error ? failed("challenge", error) : { ok: true, challenge: data as AccessChallenge };
}

export async function enquireAction(input: unknown): Promise<Outcome<{ ref: string }>> {
  const parsed = enquireSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const d = parsed.data;
  const { data, error } = await visitorClient().rpc("ev_public_enquire", {
    p_slug: d.slug,
    p_payload: {
      event_type: d.eventType,
      wanted_on: d.wantedOn,
      flexible: d.flexible,
      start_time: d.startTime,
      guests: d.guests,
      name: d.name,
      email: d.email,
      phone: d.phone,
      company: d.company,
      message: d.message,
    },
    p_challenge: d.challenge,
    p_signature: d.signature,
    p_solution: d.solution,
  });
  if (error) return failed("enquire", error);
  // a refusal comes back as an answer, so that the spent form check is kept
  const answer = data as { ref: string } | { error: string };
  return "error" in answer
    ? failed("enquire", { code: answer.error })
    : { ok: true, ref: answer.ref };
}
