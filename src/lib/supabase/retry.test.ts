import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { retryAfterTimeout, TIMEOUT_RETRY_DELAY_MS } from "./retry";

type R = { data: number | null; error: { code: string; message: string } | null };
const timeout: R = { data: null, error: { code: "57014", message: "statement timeout" } };
const other: R = { data: null, error: { code: "42501", message: "permission denied" } };
const good: R = { data: 7, error: null };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("retryAfterTimeout", () => {
  it("returns the first result when it succeeds, with no second call", async () => {
    const read = vi.fn(async () => good);
    expect(await retryAfterTimeout(read)).toBe(good);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("does not retry other errors", async () => {
    const read = vi.fn(async () => other);
    expect(await retryAfterTimeout(read)).toBe(other);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("after a statement timeout, waits, then tries exactly once more", async () => {
    const read = vi.fn<() => Promise<R>>().mockResolvedValueOnce(timeout).mockResolvedValue(good);
    const p = retryAfterTimeout(read);
    await vi.advanceTimersByTimeAsync(TIMEOUT_RETRY_DELAY_MS.min - 1);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(TIMEOUT_RETRY_DELAY_MS.max);
    expect(await p).toBe(good);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("gives the second failure back and never tries a third time", async () => {
    const read = vi.fn(async () => timeout);
    const p = retryAfterTimeout(read);
    await vi.advanceTimersByTimeAsync(TIMEOUT_RETRY_DELAY_MS.max * 3);
    expect(await p).toBe(timeout);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
