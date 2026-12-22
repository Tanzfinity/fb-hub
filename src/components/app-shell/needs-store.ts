import type { ActionItem } from "@/core/action-centre";

/** An open Action Centre item as the browser gets it: `detail` in words, `link` a full address. */
export type ActionItemSummary = Pick<
  ActionItem,
  | "kind"
  | "ref_id"
  | "title"
  | "detail"
  | "link"
  | "severity"
  | "escalated"
  | "due_at"
  | "snoozed_until"
  | "location_id"
  | "owner_name"
>;

/** The answer of GET /app/[orgSlug]/needs. `counts` and `late` are by menu page address. */
export type NeedsResult =
  | {
      ok: true;
      items: ActionItemSummary[];
      counts: Record<string, number>;
      late?: string[];
    }
  | { ok: false };

export type NeedsState =
  | { status: "idle" }
  | { status: "pending" }
  | { status: "failed"; at: number }
  | {
      status: "ready";
      at: number;
      items: ActionItemSummary[];
      counts: Record<string, number>;
      late: string[];
    };

/** An answer (or a failure) is kept this long, to spare the database. */
export const NEEDS_FRESH_MS = 60_000;
/** Longer than the database's own limit, so a request that never ends still becomes a failure. */
const GIVE_UP_MS = 20_000;

const IDLE: NeedsState = { status: "idle" };

/**
 * One copy of the person's Action Centre items in the browser, so a page view reads it at most
 * once however many places show it ("Needs attention", the header dropdowns, the tab counts).
 * Everyone asking while a read is under way shares it. A failure is kept as a failure (no count,
 * never 0) and is not tried again by itself for a minute: only `retry` does that.
 */
export function createNeedsStore(
  get: (url: string, init: RequestInit) => Promise<Response>,
  now: () => number = Date.now,
) {
  let state: NeedsState = IDLE;
  let inFlight: Promise<void> | null = null;
  // Raised by clear() and publish(): an answer still on its way from before is dropped.
  let turn = 0;
  const listeners = new Set<() => void>();
  const set = (next: NeedsState) => {
    state = next;
    for (const l of listeners) l();
  };

  function publish(result: NeedsResult) {
    turn += 1;
    inFlight = null;
    set(
      result.ok
        ? {
            status: "ready",
            at: now(),
            items: result.items,
            counts: result.counts,
            late: result.late ?? [],
          }
        : { status: "failed", at: now() },
    );
  }

  function read(url: string): Promise<void> {
    const mine = ++turn;
    // An older list stays on screen while a fresh one is read.
    if (state.status !== "ready") set({ status: "pending" });
    const run = (async () => {
      let result: NeedsResult = { ok: false };
      try {
        const res = await get(url, {
          cache: "no-store",
          signal: AbortSignal.timeout(GIVE_UP_MS),
        });
        const body = res.ok ? ((await res.json()) as NeedsResult | null) : null;
        if (body?.ok) result = body;
      } catch {
        // Offline, timed out or not JSON: a failure, said as one.
      }
      if (mine === turn) publish(result);
    })();
    inFlight = run;
    return run;
  }

  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Puts in a result read elsewhere. */
    publish,
    /** Reads once: shares a read under way and keeps an answer for a minute, unless `fresh`. */
    ensure(url: string, opts: { fresh?: boolean } = {}): Promise<void> {
      if (inFlight) return inFlight;
      const kept =
        (state.status === "ready" || state.status === "failed") &&
        now() - state.at < NEEDS_FRESH_MS;
      return kept && !opts.fresh ? Promise.resolve() : read(url);
    },
    /** Forgets everything (another business, or signed out). */
    clear() {
      turn += 1;
      inFlight = null;
      set(IDLE);
    },
  };
}

export type NeedsStore = ReturnType<typeof createNeedsStore>;

/** The browser's one store. */
export const needsStore = createNeedsStore((url, init) => fetch(url, init));

/** Shares a result with the header dropdowns and tab counts. */
export function publishNeeds(result: NeedsResult): void {
  needsStore.publish(result);
}
