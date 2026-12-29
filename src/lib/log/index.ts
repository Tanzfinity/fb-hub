import "server-only";
import { after } from "next/server";
import { currentLogger, withLogger } from "./context";
import { reportFault } from "./faults";
import { createLogger, type LogFields, type Logger } from "./logger";

export {
  createLogger,
  newRequestId,
  type LogContext,
  type LogFields,
  type Logger,
  type LogLevel,
} from "./logger";
export { redact, REDACTED } from "./redact";
export { withLogger };

/** The server's root logger. Use `logger.child({ requestId, organisationId })` per request. */
export const logger = createLogger({ onError: report });

/** After the answer has gone, so nobody waits for it; at once where there is no request. */
function report(msg: string, fields: LogFields) {
  try {
    after(() => reportFault(msg, fields));
  } catch {
    void reportFault(msg, fields);
  }
}

/** The logger of the action or request being handled (carries its ids), else the root logger. */
export function getLogger(): Logger {
  return currentLogger(logger);
}

/**
 * A part of a page that failed and says so on screen while the rest stands. `part` is a fixed name,
 * never a value from the data.
 */
export function partFailed(part: string, error?: unknown) {
  const { code, name } = (error ?? {}) as { code?: string; name?: string };
  getLogger().error("part.failed", { action: part, code: code || name });
}
