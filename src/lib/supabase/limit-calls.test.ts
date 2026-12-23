import { afterEach, describe, expect, it, vi } from "vitest";
import { limitCalls, QUIET_LIMIT_MS, QUIET_MS } from "./limit-calls";

/** A fetch whose answers are given by hand, so the order can be checked. */
function manual() {
  const started: string[] = [];
  const open = new Map<string, { ok: () => void; fail: () => void }>();
  const call = ((url: string) => {
    started.push(url);
    return new Promise<Response>((resolve, reject) =>
      open.set(url, { ok: () => resolve(new Response(url)), fail: () => reject(new Error(url)) }),
    );
  }) as unknown as typeof fetch;
  return { call, started, open };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("limitCalls (22/12/2026)", () => {
  it("runs no more than the limit at once and starts the rest in order", async () => {
    const { call, started, open } = manual();
    const limited = limitCalls(2, call);
    const all = ["a", "b", "c", "d"].map((u) => limited(u));
    await settle();
    expect(started).toEqual(["a", "b"]);
    open.get("b")!.ok();
    await settle();
    expect(started).toEqual(["a", "b", "c"]);
    open.get("a")!.ok();
    open.get("c")!.ok();
    await settle();
    expect(started).toEqual(["a", "b", "c", "d"]);
    open.get("d")!.ok();
    expect(await Promise.all((await Promise.all(all)).map((r) => r.text()))).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("gives the place back when a call fails, and passes the failure on", async () => {
    const { call, started, open } = manual();
    const limited = limitCalls(1, call);
    const first = limited("a");
    const second = limited("b");
    await settle();
    open.get("a")!.fail();
    await expect(first).rejects.toThrow("a");
    await settle();
    expect(started).toEqual(["a", "b"]);
    open.get("b")!.ok();
    expect((await second).ok).toBe(true);
    // The place is free again afterwards.
    void limited("c");
    await settle();
    expect(started).toEqual(["a", "b", "c"]);
  });
});

describe("quiet: a heavy read lets the page's other calls go first (23/12/2026)", () => {
  afterEach(() => vi.useRealTimers());
  /** Whether `quiet` has resolved, without waiting for it. */
  const watch = (quiet: Promise<void>) => {
    const seen = { done: false };
    void quiet.then(() => (seen.done = true));
    return seen;
  };

  it("waits for running and queued calls, and for a call that follows another", async () => {
    vi.useFakeTimers();
    const { call, open } = manual();
    const limited = limitCalls(1, call);
    void limited("a");
    void limited("b");
    const quiet = watch(limited.quiet());
    await vi.advanceTimersByTimeAsync(500);
    expect(quiet.done).toBe(false);
    open.get("a")!.ok();
    await vi.advanceTimersByTimeAsync(500);
    expect(quiet.done).toBe(false);
    open.get("b")!.ok();
    await vi.advanceTimersByTimeAsync(QUIET_MS / 2);
    // A card that reads once more with the answer it got.
    void limited("c");
    await vi.advanceTimersByTimeAsync(500);
    expect(quiet.done).toBe(false);
    open.get("c")!.ok();
    await vi.advanceTimersByTimeAsync(QUIET_MS * 2);
    expect(quiet.done).toBe(true);
  });

  it("goes ahead at once on a page with no other calls", async () => {
    vi.useFakeTimers();
    const quiet = watch(limitCalls(4, manual().call).quiet());
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(quiet.done).toBe(true);
  });

  it("goes ahead after the limit when another call never ends", async () => {
    vi.useFakeTimers();
    const limited = limitCalls(4, manual().call);
    void limited("stuck");
    const quiet = watch(limited.quiet());
    await vi.advanceTimersByTimeAsync(QUIET_LIMIT_MS - 2 * QUIET_MS);
    expect(quiet.done).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * QUIET_MS);
    expect(quiet.done).toBe(true);
  });
});
