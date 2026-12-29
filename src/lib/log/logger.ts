/**
 * Structured server logging with no external provider: one JSON object per line on
 * stdout (debug, info) or stderr (warn, error), which the host's log viewer collects.
 *
 * Every field passes through `redact()` (see ./redact.ts) before it is written, so a
 * password, token, cookie, NI number, date of birth or health detail never reaches the
 * logs even when a caller passes one by mistake. Still: log identifiers and outcomes,
 * never the values people typed.
 *
 *   const log = logger.child({ requestId, organisationId });
 *   log.error("action.failed", { action: "rota", error });
 */
import { redact } from "./redact";

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export type LogFields = Record<string, unknown>;

/** Correlation fields every line of a request should carry. */
export type LogContext = {
  requestId?: string;
  organisationId?: string;
  orgSlug?: string;
  userId?: string;
  [key: string]: unknown;
};

export type LogSink = (level: LogLevel, line: string) => void;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger whose lines all carry `context` as well. */
  child(context: LogContext): Logger;
}

export type LoggerOptions = {
  /** Lowest level written. Default: LOG_LEVEL env, else "debug" in development, "info" otherwise. */
  level?: LogLevel;
  sink?: LogSink;
  context?: LogContext;
  /** Called for every error line, with the fields as given (src/lib/log/faults.ts takes only codes). */
  onError?: (msg: string, fields: LogFields) => void;
  /** Clock, for tests. */
  now?: () => Date;
};

const consoleSink: LogSink = (level, line) => {
  if (level === "error" || level === "warn") console.error(line);
  else console.log(line);
};

export function parseLevel(value: string | undefined): LogLevel | undefined {
  const v = value?.trim().toLowerCase();
  return (LOG_LEVELS as readonly string[]).includes(v ?? "") ? (v as LogLevel) : undefined;
}

function defaultLevel(): LogLevel {
  return (
    parseLevel(process.env.LOG_LEVEL) ?? (process.env.NODE_ENV === "development" ? "debug" : "info")
  );
}

// Keys the logger owns; caller fields with these names are prefixed rather than overwrite them.
const RESERVED = new Set(["ts", "level", "msg"]);

export function createLogger(options: LoggerOptions = {}): Logger {
  const sink = options.sink ?? consoleSink;
  const min = LOG_LEVELS.indexOf(options.level ?? defaultLevel());
  const now = options.now ?? (() => new Date());
  const context = options.context ?? {};

  function write(level: LogLevel, msg: string, fields?: LogFields) {
    if (LOG_LEVELS.indexOf(level) < min) return;
    const merged: LogFields = {};
    for (const [k, v] of Object.entries({ ...context, ...fields })) {
      merged[RESERVED.has(k) ? `field_${k}` : k] = v;
    }
    let line: string;
    try {
      line = JSON.stringify({ ts: now().toISOString(), level, msg, ...redact(merged) });
    } catch {
      line = JSON.stringify({ ts: now().toISOString(), level, msg, logError: "unserialisable" });
    }
    try {
      sink(level, line);
    } catch {
      // Logging must never break the request it describes.
    }
    if (level !== "error") return;
    try {
      options.onError?.(msg, { ...context, ...fields });
    } catch {
      // Nor may reporting it.
    }
  }

  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
    child: (extra) => createLogger({ ...options, context: { ...context, ...extra } }),
  };
}

/** Random id (UUID) that correlates the lines of one request or action. */
export function newRequestId(): string {
  return crypto.randomUUID();
}
