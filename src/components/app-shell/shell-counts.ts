/** The menu count that is not part of the person's work list: Regulatory. */
export type ShellBadge = "regulatory";
export type ShellBadges = Partial<Record<ShellBadge, number | null>>;

/** The tab-counts answer. `counts` and `late` stay empty, for pages opened before 24/12/2026. */
export type ShellCountsAnswer = {
  counts: Record<string, number>;
  late: string[];
  badges?: ShellBadges;
};

/** A badge is read at most once a minute, to spare the database. */
export const SHELL_COUNTS_FRESH_MS = 60_000;

/**
 * Keeps the badges (per business) in the browser for a minute, read from the tab-counts GET route
 * after the page shows; two asks at once share one request. A failed answer is kept for nothing
 * and gives null, so no badge shows a wrong 0.
 */
export function createShellCountsStore(get: typeof fetch = fetch, now: () => number = Date.now) {
  // Raised by clear(): an answer still on its way for the last person is then dropped.
  let round = 0;
  const kept = new Map<string, { at: number; value: number | null }>();
  const inFlight = new Map<string, Promise<ShellCountsAnswer | null>>();

  function read(address: string): Promise<ShellCountsAnswer | null> {
    const pending = inFlight.get(address);
    if (pending) return pending;
    const answer = (async () => {
      try {
        const res = await get(address, { cache: "no-store" });
        if (!res.ok) return null;
        return (await res.json()) as ShellCountsAnswer | null;
      } catch {
        return null;
      }
    })();
    inFlight.set(address, answer);
    void answer.then(() => {
      if (inFlight.get(address) === answer) inFlight.delete(address);
    });
    return answer;
  }

  return {
    /** Forgets everything: one person's counts are never left for the next to sign in. */
    clear() {
      round++;
      kept.clear();
      inFlight.clear();
    },

    /** The badges asked for: kept for a minute per business; null on failure. */
    async badges(url: string, names: ShellBadge[]): Promise<ShellBadges | null> {
      const out: ShellBadges = {};
      const missing = names.filter((b) => {
        const hit = kept.get(`${url}|${b}`);
        if (!hit || now() - hit.at >= SHELL_COUNTS_FRESH_MS) return true;
        out[b] = hit.value;
        return false;
      });
      if (!missing.length) return out;
      const asked = round;
      const answer = await read(`${url}?${missing.map((b) => `b=${b}`).join("&")}`);
      if (!answer || asked !== round) return null;
      const at = now();
      for (const b of missing) {
        const value = answer.badges?.[b] ?? null;
        out[b] = value;
        kept.set(`${url}|${b}`, { at, value });
      }
      return out;
    },
  };
}

export type ShellCountsStore = ReturnType<typeof createShellCountsStore>;

/** The browser's one store (module level, so it outlives page changes). */
export const shellCounts = createShellCountsStore((...a) => fetch(...a));
