// Retry with exponential back-off and full jitter. Pure apart from the injected sleep and
// random source, so tests run instantly and deterministically.
import { classifyError, isRetryable } from "./errors.ts";

export type BackoffOptions = {
  /** First delay before jitter, in milliseconds. */
  baseMs?: number;
  /** Largest delay, in milliseconds. */
  maxMs?: number;
  /** Returns a number in [0, 1). */
  random?: () => number;
};

/**
 * The delay before retry number `attempt` (1 = the first retry): a random value between
 * half and all of min(maxMs, baseMs × 2^(attempt − 1)).
 */
export function backoffDelay(attempt: number, opts: BackoffOptions = {}): number {
  const base = opts.baseMs ?? 1_000;
  const max = opts.maxMs ?? 60_000;
  const random = opts.random ?? Math.random;
  const n = Math.max(1, Math.floor(attempt));
  const ceiling = Math.min(max, base * 2 ** Math.min(n - 1, 30));
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

export type RetryOptions = BackoffOptions & {
  /** Tries in all, including the first (default 3). */
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Defaults to the integration error codes: timeouts, rate limits and faults are retried. */
  shouldRetry?: (e: unknown) => boolean;
  signal?: AbortSignal;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `fn`, retrying failures that may pass on a later try. Rethrows the last failure. */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const sleep = opts.sleep ?? defaultSleep;
  const shouldRetry = opts.shouldRetry ?? ((e: unknown) => isRetryable(classifyError(e).code));
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      if (attempt >= maxAttempts || !shouldRetry(e) || opts.signal?.aborted) throw e;
      await sleep(backoffDelay(attempt, opts));
    }
  }
}

/** Seconds before the database queues the next attempt of a failed run (integration_retry_run). */
export function retryDelaySeconds(attempt: number, random: () => number = Math.random): number {
  return Math.round(backoffDelay(attempt, { baseMs: 30_000, maxMs: 3_600_000, random }) / 1000);
}
