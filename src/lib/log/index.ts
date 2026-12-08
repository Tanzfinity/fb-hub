import "server-only";
import { currentLogger, withLogger } from "./context";
import { createLogger, type Logger } from "./logger";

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
export const logger = createLogger();

/** The logger of the action or request being handled (carries its ids), else the root logger. */
export function getLogger(): Logger {
  return currentLogger(logger);
}
