import { solveChallenge, type AccessChallenge } from "@/lib/proof-of-work";

export type Proof = { challenge: string; signature: string; solution: string };
type Ask = () => Promise<{ ok: true; challenge: AccessChallenge } | { ok: false }>;

/** A new challenge from the database and its answer, worked out in this browser. */
export async function newProof(ask: Ask, signal: AbortSignal): Promise<Proof | null> {
  const result = await ask();
  if (!result.ok) return null;
  // The database refuses a check under 3 seconds old. A browser that fills the form in by itself can
  // be quicker than that, so the wait happens here and not as an error.
  const oldEnough = new Promise((done) => setTimeout(done, 3500));
  const { challenge, signature } = result.challenge;
  const solution = await solveChallenge(result.challenge, signal);
  await oldEnough;
  return solution ? { challenge, signature, solution } : null;
}
