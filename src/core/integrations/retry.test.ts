import { describe, expect, it, vi } from "vitest";
import { IntegrationError } from "./errors";
import { backoffDelay, retryDelaySeconds, withRetry } from "./retry";

describe("backoffDelay", () => {
  it("doubles from the base, with jitter between half and all of the step", () => {
    expect(backoffDelay(1, { baseMs: 1000, random: () => 0 })).toBe(500);
    expect(backoffDelay(1, { baseMs: 1000, random: () => 0.999999 })).toBe(1000);
    expect(backoffDelay(3, { baseMs: 1000, random: () => 0 })).toBe(2000);
  });

  it("never passes the maximum, even for huge attempt numbers", () => {
    expect(backoffDelay(500, { baseMs: 1000, maxMs: 8000, random: () => 0.999999 })).toBe(8000);
    expect(backoffDelay(0, { baseMs: 1000, random: () => 0 })).toBe(500);
  });

  it("gives the database retry a delay of 15 s to 1 h", () => {
    expect(retryDelaySeconds(1, () => 0)).toBe(15);
    expect(retryDelaySeconds(20, () => 0.999999)).toBe(3600);
  });
});

describe("withRetry", () => {
  const sleep = vi.fn(async () => undefined);

  it("retries timeouts and faults, then succeeds", async () => {
    let n = 0;
    const result = await withRetry(
      async () => {
        n++;
        if (n < 3) throw new IntegrationError(n === 1 ? "timeout" : "fault");
        return "ok";
      },
      { sleep, random: () => 0 },
    );
    expect(result).toBe("ok");
    expect(n).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does not retry auth, config or validation failures", async () => {
    for (const code of ["auth", "config", "validation"] as const) {
      let n = 0;
      await expect(
        withRetry(
          async () => {
            n++;
            throw new IntegrationError(code);
          },
          { sleep },
        ),
      ).rejects.toMatchObject({ code });
      expect(n).toBe(1);
    }
  });

  it("stops after maxAttempts and rethrows the last failure", async () => {
    let n = 0;
    await expect(
      withRetry(
        async () => {
          n++;
          throw new IntegrationError("rate_limited", `try ${n}`);
        },
        { sleep, maxAttempts: 2 },
      ),
    ).rejects.toMatchObject({ detail: "try 2" });
    expect(n).toBe(2);
  });

  it("treats an AbortError as a timeout (retried) and stops when the signal is aborted", async () => {
    const controller = new AbortController();
    let n = 0;
    await expect(
      withRetry(
        async () => {
          n++;
          controller.abort();
          throw Object.assign(new Error("x"), { name: "AbortError" });
        },
        { sleep, signal: controller.signal },
      ),
    ).rejects.toThrow();
    expect(n).toBe(1);
  });
});
