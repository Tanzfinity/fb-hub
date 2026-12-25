"use server";

// Called by the organiser from a private link: no sign-in and no session. Every rule is in the
// database functions, because anyone can call those directly. Never log the code or the name.
import { visitorClient } from "@/core/visitor/client";
import type { AccessChallenge } from "@/lib/proof-of-work";
import { acceptSchema, tokenSchema } from "./schemas";
import type { AcceptError, PublicDocument } from "./types";

export async function openDocument(
  token: unknown,
): Promise<{ ok: true; document: PublicDocument | null } | { ok: false }> {
  const parsed = tokenSchema.safeParse(token);
  if (!parsed.success) return { ok: true, document: null };
  const { data, error } = await visitorClient().rpc("ev_public_document", { p_token: parsed.data });
  if (error) {
    console.error("[event-document] open failed", { code: error.code });
    return { ok: false };
  }
  return { ok: true, document: data as PublicDocument | null };
}

export async function documentChallenge(): Promise<
  { ok: true; challenge: AccessChallenge } | { ok: false }
> {
  const { data, error } = await visitorClient().rpc("ev_public_challenge");
  return error ? { ok: false } : { ok: true, challenge: data as AccessChallenge };
}

export async function acceptDocument(
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: AcceptError }> {
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "name" };
  const d = parsed.data;
  const { data, error } = await visitorClient().rpc("ev_public_accept", {
    p_token: d.token,
    p_name: d.name,
    p_challenge: d.challenge,
    p_signature: d.signature,
    p_solution: d.solution,
  });
  if (error) {
    if (error.code === "22023")
      return { ok: false, error: error.message.includes("form check") ? "check" : "name" };
    console.error("[event-document] accept failed", { code: error.code });
    return { ok: false, error: "generic" };
  }
  // a refusal comes back as an answer, so that the spent form check is kept
  const answer = data as { state: string } | { error: string };
  if (!("error" in answer)) return { ok: true };
  const words: Record<string, AcceptError> = { EV404: "gone", EV409: "late", EV429: "busy" };
  return { ok: false, error: words[answer.error] ?? "generic" };
}
