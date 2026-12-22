/** How many database calls one page may have open at the same moment. */
export const CALLS_AT_ONCE = 4;

/**
 * Runs at most `limit` calls at a time; the rest wait their turn, in order.
 *
 * Why (22/12/2026): the database API opens another connection for each call made at the same
 * moment and drops it when idle, and a new connection prepares every access rule again. The
 * Overview makes about 40 reads at once, so it paid for ten new connections on one small
 * processor. With four, the same page used 26% less database processor time on new connections
 * (754 → 558 ms) and 34% less on used ones (440 → 290 ms), measured on the local copy.
 */
export function limitCalls(limit: number, call: typeof fetch): typeof fetch {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (input, init) => {
    if (running < limit) running++;
    // A finished call hands its place straight to the next, so `running` stays the same.
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await call(input, init);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
