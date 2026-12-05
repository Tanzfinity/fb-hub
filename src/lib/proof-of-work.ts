/**
 * The check on the public request-access form (no outside service): find a number
 * whose SHA-256 with the challenge starts with `bits` zero bits. The database checks
 * the answer in request_access(). Runs in the browser while the person types.
 */
export type AccessChallenge = { challenge: string; signature: string; bits: number };

/** True when the first `bits` bits of the hash are zero. */
export function hasLeadingZeroBits(hash: Uint8Array, bits: number): boolean {
  let i = 0;
  let rest = bits;
  while (rest >= 8) {
    if (hash[i] !== 0) return false;
    i += 1;
    rest -= 8;
  }
  return rest === 0 || hash[i] < 256 >> rest;
}

/** Tries numbers in batches (so the page stays responsive) until one works. */
export async function solveChallenge(
  { challenge, bits }: Pick<AccessChallenge, "challenge" | "bits">,
  signal?: AbortSignal,
  batch = 512,
): Promise<string | null> {
  const encoder = new TextEncoder();
  for (let start = 0; start < 1e12; start += batch) {
    if (signal?.aborted) return null;
    const tries = Array.from({ length: batch }, (_, k) => start + k);
    const hashes = await Promise.all(
      tries.map((n) => crypto.subtle.digest("SHA-256", encoder.encode(`${challenge}:${n}`))),
    );
    const found = hashes.findIndex((h) => hasLeadingZeroBits(new Uint8Array(h), bits));
    if (found >= 0) return String(tries[found]);
  }
  return null;
}
