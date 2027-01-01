// Integration errors and how they are reported. A sync failure is recorded as one of a fixed
// list of codes plus a short detail that providers build from fixed text: never a reply body,
// a credential or anyone's personal data.
import type { SyncErrorCode } from "./types.ts";

export class IntegrationError extends Error {
  // Plain fields, so that the local app can run this file as it is (Node strips types only).
  readonly code: SyncErrorCode;
  /** Short, data-free explanation (at most 200 characters are kept). */
  readonly detail: string | null;
  constructor(code: SyncErrorCode, detail: string | null = null) {
    super(code);
    this.code = code;
    this.detail = detail;
    this.name = "IntegrationError";
  }
}

/** Failures that may succeed if tried again later. Auth, config and validation need a person. */
export function isRetryable(code: SyncErrorCode): boolean {
  return code === "timeout" || code === "rate_limited" || code === "fault";
}

const isTimeout = (e: unknown) =>
  e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");

/** Reduces any thrown value to a code and a safe detail. Unknown errors keep no message. */
export function classifyError(e: unknown): { code: SyncErrorCode; detail: string | null } {
  if (e instanceof IntegrationError)
    return { code: e.code, detail: e.detail?.slice(0, 200) ?? null };
  if (isTimeout(e)) return { code: "timeout", detail: null };
  return { code: "fault", detail: null };
}

export type IntegrationLogEntry = {
  event:
    | "sync_finished"
    | "sync_failed"
    | "sync_skipped"
    | "webhook"
    | "webhook_failed"
    | "worker_refused"
    | "worker_finished";
  provider: string;
  runId?: string;
  connectionId?: string;
  code?: SyncErrorCode | string;
  counts?: Record<string, number>;
};

/**
 * Error reporting: one structured line per outcome, with ids, codes and counts only. The
 * shared logger (src/lib/log, agent A6) can replace console when it lands.
 */
export function reportIntegration(
  entry: IntegrationLogEntry,
  sink: (line: string) => void = (line) => console.info(line),
): void {
  sink(JSON.stringify({ scope: "integrations", ...entry }));
}
