import { AsyncLocalStorage } from "node:async_hooks";
import type { Logger } from "./logger";

/**
 * The logger of the request or action being handled, so helpers deep in the call
 * stack (e.g. `throwDbError`) log with the same request and organisation ids.
 */
const storage = new AsyncLocalStorage<Logger>();

export function withLogger<T>(log: Logger, fn: () => T): T {
  return storage.run(log, fn);
}

/** The current request's logger, or `fallback` outside one. */
export function currentLogger(fallback: Logger): Logger {
  return storage.getStore() ?? fallback;
}
