"use server";

// Called by applicants: no sign-in and no session. Every rule and limit is in the database
// functions, because anyone can call those directly.
import { visitorClient } from "@/core/visitor/client";
import type { AccessChallenge } from "@/lib/proof-of-work";
import {
  applyErrorFrom,
  applySchema,
  tokenSchema,
  type ApplicationState,
  type ApplyError,
} from "./page-text";

type Outcome<T> = ({ ok: true } & T) | { ok: false; error: ApplyError };
/** The code only: a message could repeat what somebody typed. */
const failed = (what: string, error: { code?: string; message?: string }) => {
  const word = applyErrorFrom(error);
  if (word === "generic") console.error(`[jobs] ${what} failed`, { code: error.code });
  return { ok: false, error: word } as const;
};

export async function challengeAction(): Promise<Outcome<{ challenge: AccessChallenge }>> {
  const { data, error } = await visitorClient().rpc("access_challenge");
  if (error) return failed("challenge", error);
  // twice the work of the access form, as for the other public forms (job_public_apply asks for it)
  const challenge = data as AccessChallenge;
  return { ok: true, challenge: { ...challenge, bits: challenge.bits + 1 } };
}

export async function applyAction(
  input: unknown,
): Promise<Outcome<{ token: string; ticket: string | null }>> {
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const d = parsed.data;
  const { data, error } = await visitorClient().rpc("job_public_apply", {
    p_slug: d.slug,
    p_vacancy: d.vacancy,
    p_payload: {
      name: d.name,
      email: d.email,
      phone: d.phone,
      right_to_work: d.rightToWork === "yes",
      start_on: d.startOn,
      answers: d.answers,
      questions: d.questions,
      months: d.months,
      source: d.source,
      source_name: d.source === "college" ? d.sourceName : "",
      keep: d.keep,
      file: d.file,
    },
    p_challenge: d.challenge,
    p_signature: d.signature,
    p_solution: d.solution,
  });
  if (error) return failed("apply", error);
  // a refusal comes back as an answer, so that the spent form check is kept
  const answer = data as { token: string; ticket: string | null } | { error: string };
  return "error" in answer ? failed("apply", { code: answer.error }) : { ok: true, ...answer };
}

/** The applicant's own link. Null: nothing there (deleted, unknown, or the business closed). */
export async function statusAction(
  token: unknown,
  what?: unknown,
): Promise<{ ok: true; application: ApplicationState | null } | { ok: false }> {
  if (!tokenSchema.safeParse(token).success) return { ok: true, application: null };
  const act = what === "withdraw" || what === "keep" || what === "forget" ? what : null;
  const { data, error } = await visitorClient().rpc("job_public_status", {
    p_token: token as string,
    p_do: act,
  });
  if (error) {
    console.error("[jobs] status failed", { code: error.code });
    return { ok: false };
  }
  return { ok: true, application: data as ApplicationState | null };
}
