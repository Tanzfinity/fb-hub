export type StartError = "unavailable" | "busy";
export type StartResult = { slug?: string; error?: StartError | "timeout" };

/** How long to wait before the second and the third go. */
export const RETRY_WAITS_MS = [1500, 4000];

/**
 * Starts the demo, and tries again when the database was too busy to finish in time or the connection
 * dropped. Safe to repeat: a stopped start leaves nothing behind and a finished one is reused.
 */
export async function startWithRetry(
  call: () => Promise<StartResult>,
  {
    wait = (ms) => new Promise((done) => setTimeout(done, ms)),
    onRetry,
  }: { wait?: (ms: number) => Promise<void>; onRetry?: () => void } = {},
): Promise<{ slug?: string; error?: StartError }> {
  for (let go = 0; ; go++) {
    // No answer at all: the visitor's connection dropped.
    const result = await call().catch(() => null);
    if (result?.slug) return { slug: result.slug };
    if (result && result.error !== "timeout") return { error: result.error ?? "unavailable" };
    if (go >= RETRY_WAITS_MS.length) return { error: result ? "busy" : "unavailable" };
    onRetry?.();
    await wait(RETRY_WAITS_MS[go]);
  }
}
