import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { startDemo } from "./actions";
import { GO_LIMIT_MS, RETRY_WAITS_MS, startWithRetry, type StartResult } from "./start";

describe("startWithRetry", () => {
  const wait = vi.fn<(ms: number) => Promise<void>>(async () => {});
  const onRetry = vi.fn();
  const answers = (...list: (StartResult | Error)[]) => {
    const call = vi.fn(async () => {
      const next = list.shift()!;
      if (next instanceof Error) throw next;
      return next;
    });
    return call;
  };
  beforeEach(() => vi.clearAllMocks());

  it("opens the demo at the first go without waiting", async () => {
    const call = answers({ slug: "demo-1" });
    expect(await startWithRetry(call, { wait, onRetry })).toEqual({ slug: "demo-1" });
    expect(call).toHaveBeenCalledTimes(1);
    expect(wait).not.toHaveBeenCalled();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("tries again after a timeout, and says so", async () => {
    const call = answers({ error: "timeout" }, { slug: "demo-1" });
    expect(await startWithRetry(call, { wait, onRetry })).toEqual({ slug: "demo-1" });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(wait).toHaveBeenCalledWith(RETRY_WAITS_MS[0]);
  });

  it("tries again when the connection drops", async () => {
    const call = answers(new TypeError("Failed to fetch"), { slug: "demo-1" });
    expect(await startWithRetry(call, { wait, onRetry })).toEqual({ slug: "demo-1" });
  });

  it("stops after three goes and says the demo is busy", async () => {
    const call = vi.fn(async (): Promise<StartResult> => ({ error: "timeout" }));
    expect(await startWithRetry(call, { wait, onRetry })).toEqual({ error: "busy" });
    expect(call).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual(RETRY_WAITS_MS.map((ms) => [ms]));
  });

  it("says unavailable when the connection keeps dropping", async () => {
    const call = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await startWithRetry(call, { wait, onRetry })).toEqual({ error: "unavailable" });
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("gives up on a go that never answers, and tries again", async () => {
    vi.useFakeTimers();
    try {
      const call = vi
        .fn<() => Promise<StartResult>>()
        .mockReturnValueOnce(new Promise(() => {}))
        .mockResolvedValueOnce({ slug: "demo-1" });
      const result = startWithRetry(call, { wait });
      await vi.advanceTimersByTimeAsync(GO_LIMIT_MS - 1);
      expect(call).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toEqual({ slug: "demo-1" });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops when the visitor leaves the page during a wait", async () => {
    let gone = false;
    const call = vi.fn(async (): Promise<StartResult> => ({ error: "timeout" }));
    const leave = async () => {
      gone = true;
    };
    expect(await startWithRetry(call, { wait: leave, hasLeft: () => gone })).toBeNull();
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("does not open the demo for a visitor who has left", async () => {
    const call = answers({ slug: "demo-1" });
    expect(await startWithRetry(call, { wait, hasLeft: () => true })).toBeNull();
  });

  it.each(["busy", "unavailable"] as const)(
    "does not repeat a real refusal (%s)",
    async (error) => {
      const call = answers({ error });
      expect(await startWithRetry(call, { wait, onRetry })).toEqual({ error });
      expect(call).toHaveBeenCalledTimes(1);
    },
  );
});

describe("startDemo", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each([
    ["57014", "timeout"],
    ["55P03", "timeout"],
    ["40P01", "timeout"],
    ["PGRST003", "timeout"],
    ["PGRST002", "timeout"],
    ["53300", "timeout"],
    ["", "timeout"],
    [undefined, "timeout"],
    ["P0001", "busy"],
    ["42501", "unavailable"],
  ])("answers database code %s with %s", async (code, error) => {
    rpc.mockResolvedValue({ data: null, error: { code } });
    expect(await startDemo()).toEqual({ error });
  });

  it("gives the address of the demo", async () => {
    rpc.mockResolvedValue({ data: "demo-1", error: null });
    expect(await startDemo()).toEqual({ slug: "demo-1" });
  });
});
