import type { ActionItem } from "@/core/action-centre";
import { workCount } from "@/core/my-work";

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

/**
 * The answer of GET /app/[orgSlug]/needs. `counts` and `late` are by menu page address. `readAt` is
 * the server's time when the read began, so an older list never replaces a newer one.
 */
export type NeedsResult =
  | {
      ok: true;
      readAt: number;
      items: ActionItemSummary[];
      counts: Record<string, number>;
      late?: string[];
    }
  | { ok: false; readAt?: number };

export type NeedsState =
  | { status: "idle" }
  | { status: "pending" }
  | {
      /** Only the numbers, kept from the last page load (never titles or names). */
      status: "kept";
      at: number;
      count: number;
      counts: Record<string, number>;
      late: string[];
    }
  | { status: "failed"; at: number }
  | {
      status: "ready";
      at: number;
      readAt: number;
      items: ActionItemSummary[];
      counts: Record<string, number>;
      late: string[];
    };

/**
 * An answer is kept this long, to spare the database (owner, 31/12/2026: five minutes). Pages that
 * show the list itself read it afresh each time and hand it over, so the number follows them.
 */
export const NEEDS_FRESH_MS = 5 * 60_000;
/** A failure is kept only this long: there is no number to show meanwhile. */
export const NEEDS_RETRY_MS = 60_000;
/** Longer than the database's own limit, so a request that never ends still becomes a failure. */
const GIVE_UP_MS = 20_000;

const IDLE: NeedsState = { status: "idle" };

/** Where the numbers wait between two full page loads in one tab. */
export type NeedsBox = {
  read: () => string | null;
  write: (value: string) => void;
  remove: () => void;
};
type Kept = { key: string } & Omit<Extract<NeedsState, { status: "kept" }>, "status">;

/**
 * One copy of the person's Action Centre items in the browser, so a page view reads it at most
 * once however many places show it (the red number, "Needs attention", the staff tab counts).
 * Everyone asking while a read is under way shares it. A failure is kept as a failure (no count,
 * never 0) and is not tried again by itself for a minute: only `retry` does that.
 */
export function createNeedsStore(
  get: (url: string, init: RequestInit) => Promise<Response>,
  now: () => number = Date.now,
  box?: NeedsBox,
) {
  let state: NeedsState = IDLE;
  let inFlight: Promise<void> | null = null;
  // The business and person the numbers belong to, so they never show for anyone else.
  let key: string | null = null;
  // Raised by clear() and give(): an answer still on its way from before is dropped.
  let turn = 0;
  const listeners = new Set<() => void>();
  const set = (next: NeedsState) => {
    state = next;
    for (const l of listeners) l();
  };

  /** Leaves the numbers for the next full page load. */
  function keep() {
    if (!key || state.status !== "ready") return;
    const { at, items, counts, late } = state;
    box?.write(JSON.stringify({ key, at, count: workCount(items, at), counts, late } as Kept));
  }

  /** The numbers left by the last page load, less than five minutes ago. */
  function recall(): boolean {
    let was: Kept | null = null;
    try {
      was = JSON.parse(box?.read() ?? "null") as Kept | null;
    } catch {
      // Not ours, or damaged: read as usual.
    }
    if (!key || was?.key !== key || !(now() - was.at < NEEDS_FRESH_MS)) return false;
    const { at, count, counts, late } = was;
    set({ status: "kept", at, count, counts, late });
    return true;
  }

  function publish(result: NeedsResult) {
    turn += 1;
    inFlight = null;
    set(
      result.ok
        ? {
            status: "ready",
            at: now(),
            readAt: result.readAt,
            items: result.items,
            counts: result.counts,
            late: result.late ?? [],
          }
        : { status: "failed", at: now() },
    );
    if (result.ok) keep();
    else box?.remove();
  }

  function read(url: string): Promise<void> {
    const mine = ++turn;
    // An older list or number stays on screen while a fresh one is read.
    if (state.status !== "ready" && state.status !== "kept") set({ status: "pending" });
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
    /** Whose numbers these are (business and person); called before anything is read. */
    begin(owner: string) {
      key = owner;
      keep();
    },
    /**
     * The list a page has read for itself, so nothing else reads it again. Browser Back shows a
     * page with its old list: that one is ignored.
     */
    give(result: NeedsResult & { readAt: number }) {
      if (state.status === "ready" && result.readAt <= state.readAt) return;
      publish(result);
    },
    /** Reads once: shares a read under way and keeps an answer for five minutes (a failure for one), unless `fresh`. */
    ensure(url: string, opts: { fresh?: boolean } = {}): Promise<void> {
      if (inFlight) return inFlight;
      if (opts.fresh) return read(url);
      const kept =
        ((state.status === "ready" || state.status === "kept") &&
          now() - state.at < NEEDS_FRESH_MS) ||
        (state.status === "failed" && now() - state.at < NEEDS_RETRY_MS);
      return kept || (state.status === "idle" && recall()) ? Promise.resolve() : read(url);
    },
    /** Forgets everything (another business, or signed out). */
    clear() {
      turn += 1;
      inFlight = null;
      key = null;
      box?.remove();
      set(IDLE);
    },
  };
}

export type NeedsStore = ReturnType<typeof createNeedsStore>;

const KEY = "taventra-work";
/** This tab only; storage that is full or switched off just means one more read. */
const tabBox: NeedsBox = {
  read: () => attempt(() => sessionStorage.getItem(KEY)) ?? null,
  write: (value) => void attempt(() => sessionStorage.setItem(KEY, value)),
  remove: () => void attempt(() => sessionStorage.removeItem(KEY)),
};
function attempt<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

/** The browser's one store. */
export const needsStore = createNeedsStore((url, init) => fetch(url, init), Date.now, tabBox);
