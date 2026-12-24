import { createTranslator } from "next-intl";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNeedsStore, type NeedsState } from "@/components/app-shell/needs-store";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl", async (load) => ({
  ...(await load<typeof import("next-intl")>()),
  useTranslations: (namespace: "common") =>
    createTranslator({ locale: "en-GB", messages, namespace }),
}));

import { answeredSince, NeedsView, type NeedsWords } from "./needs-attention";
import { SETTLE_LIMIT_MS, whenSettled } from "./when-settled";

const n = messages.departmentHome.needs;
const words: NeedsWords = {
  title: n.title,
  intro: n.intro,
  loading: n.loading,
  failed: n.failed,
  tryAgain: messages.departmentHome.tryAgain,
  tryingAgain: messages.departmentHome.tryingAgain,
  empty: n.empty,
  seeAll: n.seeAll,
  count: n.count,
};
const view = (state: NeedsState, retrying = false) =>
  renderToString(
    <NeedsView
      state={state}
      retrying={retrying}
      onRetry={() => {}}
      actionsUrl="/app/x/actions"
      words={words}
    />,
  );

const AT = Date.parse("2026-12-22T10:00:00Z");
const item = (over: Record<string, unknown> = {}) => ({
  kind: "task_overdue" as never,
  ref_id: "r1",
  title: "Order linen",
  detail: "Spa",
  link: "/app/x/tasks/r1",
  severity: "warning" as never,
  escalated: false,
  due_at: "2026-12-22T09:00:00Z",
  snoozed_until: null,
  location_id: null,
  owner_name: null,
  ...over,
});
const ready = (items: ReturnType<typeof item>[]): NeedsState => ({
  status: "ready",
  at: AT,
  readAt: AT,
  items,
  counts: {},
  late: [],
});

describe("Needs attention", () => {
  it("a failure says so and offers Try again, never that all is well", () => {
    const html = view({ status: "failed", at: AT });
    expect(html).toContain(n.failed);
    expect(html).toContain(">Try again</button>");
    expect(html).not.toContain(n.empty);
  });

  it("while trying again the button stays, so focus is not lost", () => {
    for (const state of [{ status: "pending" }, { status: "failed", at: AT }] as NeedsState[]) {
      const html = view(state, true);
      expect(html).toContain('aria-disabled="true"');
      expect(html).toContain(words.tryingAgain);
    }
  });

  it("waiting is not shown as empty", () => {
    const html = view({ status: "idle" });
    expect(html).toContain(n.loading);
    expect(html).not.toContain(n.empty);
  });

  it("lists at most five open items, without snoozed ones, and says the count politely", () => {
    const html = view(
      ready([
        item({ ref_id: "z", title: "Snoozed one", snoozed_until: "2026-12-23T10:00:00Z" }),
        ...Array.from({ length: 7 }, (_, i) => item({ ref_id: `r${i}`, title: `Job ${i}` })),
      ]),
    );
    expect(html).toMatch(/role="status"[^>]*>7 open</);
    expect(html).toContain("Job 4");
    expect(html).not.toContain("Job 5");
    expect(html).not.toContain("Snoozed one");
  });

  it("says there is nothing only after an answer with nothing in it", () => {
    expect(view(ready([]))).toContain(n.empty);
  });
});

describe("the read", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const page = (state: DocumentReadyState) => {
    const waiting = new Set<() => void>();
    return {
      loaded: () => waiting.forEach((go) => go()),
      waiting,
      readyState: () => state,
      onLoad: (go: () => void) => {
        waiting.add(go);
        return () => void waiting.delete(go);
      },
    };
  };
  const storeWith = (...answers: Response[]) => {
    const get = vi.fn(async () => answers.shift()!);
    return { get, store: createNeedsStore(get, () => AT) };
  };
  const okay = () => Response.json({ ok: true, items: [item()], counts: {} });

  it("waits for the page, then reads once", () => {
    const run = vi.fn();
    const p = page("interactive");
    whenSettled(run, p);
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
    p.loaded();
    vi.advanceTimersByTime(SETTLE_LIMIT_MS * 2);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not wait for ever", () => {
    const run = vi.fn();
    whenSettled(run, page("interactive"));
    vi.advanceTimersByTime(SETTLE_LIMIT_MS + 1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("an effect run twice (StrictMode) fetches once; leaving at once fetches nothing", async () => {
    const { get, store } = storeWith(okay());
    const p = page("complete");
    const run = () => void store.ensure("/app/x/needs");
    whenSettled(run, p)();
    await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS);
    expect(get).not.toHaveBeenCalled();
    whenSettled(run, p);
    await vi.advanceTimersByTimeAsync(SETTLE_LIMIT_MS);
    expect(get).toHaveBeenCalledTimes(1);
    expect(p.waiting.size).toBe(1);
  });

  it("shares the read with the header: before, during or after it", async () => {
    let done: (r: Response) => void = () => {};
    const get = vi.fn(() => new Promise<Response>((r) => (done = r)));
    const store = createNeedsStore(get, () => AT);
    const card = () =>
      answeredSince(store.get(), AT) ? undefined : store.ensure("/app/x/needs", { fresh: true });
    // The card asks, then a dropdown opens while it waits.
    const first = card();
    const dropdown = store.ensure("/app/x/needs");
    done(okay());
    await Promise.all([first, dropdown]);
    await store.ensure("/app/x/needs");
    // A dropdown that was quicker than the card.
    await card();
    expect(get).toHaveBeenCalledTimes(1);
    // An answer kept from an earlier page is asked for again.
    expect(answeredSince(store.get(), AT + 1)).toBe(false);
  });

  it("a failure is not tried again by itself; Try again reads once more", async () => {
    const { get, store } = storeWith(new Response(null, { status: 503 }), okay());
    await store.ensure("/app/x/needs");
    expect(store.get().status).toBe("failed");
    await store.ensure("/app/x/needs");
    expect(get).toHaveBeenCalledTimes(1);
    await store.ensure("/app/x/needs", { fresh: true });
    expect(get).toHaveBeenCalledTimes(2);
    expect(store.get().status).toBe("ready");
  });
});
