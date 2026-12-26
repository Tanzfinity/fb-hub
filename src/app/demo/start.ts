export type StartError = "unavailable" | "busy";
export type StartResult = { slug?: string; error?: StartError | "timeout" };

/** How long to wait before the second and the third go. */
export const RETRY_WAITS_MS = [1500, 4000];

/** How long one go may take. The database itself gives up after 8 seconds. */
export const GO_LIMIT_MS = 20_000;

/** One go, given up as "timeout" when nothing comes back at all. */
async function withLimit(call: () => Promise<StartResult>): Promise<StartResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<StartResult>((done) => {
    timer = setTimeout(() => done({ error: "timeout" }), GO_LIMIT_MS);
  });
  try {
    return await Promise.race([call(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Starts the demo, and tries again when the database was too busy to finish in time or the connection
 * dropped. Repeating is safe because `start_demo` holds a lock for the visitor: a second call waits for
 * the first and gets the same demo. Gives null when the visitor left the page meanwhile.
 */
export async function startWithRetry(
  call: () => Promise<StartResult>,
  {
    wait = (ms) => new Promise((done) => setTimeout(done, ms)),
    onRetry,
    hasLeft = () => false,
  }: {
    wait?: (ms: number) => Promise<void>;
    onRetry?: () => void;
    hasLeft?: () => boolean;
  } = {},
): Promise<{ slug?: string; error?: StartError } | null> {
  for (let go = 0; ; go++) {
    // No answer at all: the visitor's connection dropped.
    const result = await withLimit(call).catch(() => null);
    if (hasLeft()) return null;
    if (result?.slug) return { slug: result.slug };
    if (result && result.error !== "timeout") return { error: result.error ?? "unavailable" };
    if (go >= RETRY_WAITS_MS.length) return { error: result ? "busy" : "unavailable" };
    onRetry?.();
    await wait(RETRY_WAITS_MS[go]);
    if (hasLeft()) return null;
  }
}
