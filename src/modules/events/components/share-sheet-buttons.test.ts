import { describe, expect, it, vi } from "vitest";
import { recordShare } from "./share-sheet-buttons";

vi.mock("../actions", () => ({ logSheetShared: vi.fn() }));

describe("recordShare", () => {
  it("waits for the record when it answers in time", async () => {
    const log = vi.fn(async () => ({ ok: true }));
    await recordShare(log, 50);
    expect(log).toHaveBeenCalledTimes(1);
  });
  it("goes ahead when the record fails", async () => {
    await expect(recordShare(async () => Promise.reject(new Error("down")), 50)).resolves.toBe(
      undefined,
    );
  });
  it("goes ahead when the record hangs, after the timeout", async () => {
    vi.useFakeTimers();
    let done = false;
    const p = recordShare(() => new Promise(() => {}), 3000).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
    vi.useRealTimers();
  });
});
