import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger, newRequestId, parseLevel, type LogLevel } from "./logger";

function capture(level?: LogLevel) {
  const lines: { level: LogLevel; entry: Record<string, unknown> }[] = [];
  const log = createLogger({
    level,
    now: () => new Date("2026-12-08T09:30:00Z"),
    sink: (l, line) => lines.push({ level: l, entry: JSON.parse(line) }),
  });
  return { log, lines };
}

describe("createLogger", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("writes one JSON object per line with time, level and message", () => {
    const { log, lines } = capture("debug");
    log.info("action.done", { action: "rota", count: 3 });
    expect(lines).toEqual([
      {
        level: "info",
        entry: {
          ts: "2026-12-08T09:30:00.000Z",
          level: "info",
          msg: "action.done",
          action: "rota",
          count: 3,
        },
      },
    ]);
  });

  it("drops lines below the minimum level", () => {
    const { log, lines } = capture("warn");
    log.debug("a");
    log.info("b");
    log.warn("c");
    log.error("d");
    expect(lines.map((l) => l.entry.msg)).toEqual(["c", "d"]);
  });

  it("reads the level from LOG_LEVEL when none is given", () => {
    vi.stubEnv("LOG_LEVEL", "error");
    const { log, lines } = capture();
    log.warn("ignored");
    log.error("kept");
    expect(lines.map((l) => l.entry.msg)).toEqual(["kept"]);
  });

  it("carries request and organisation correlation through child loggers", () => {
    const { log, lines } = capture("info");
    const child = log.child({ requestId: "req-1", organisationId: "org-1" });
    const grandchild = child.child({ action: "stock" });
    grandchild.error("action.failed", { code: "P0001" });
    expect(lines[0].entry).toMatchObject({
      requestId: "req-1",
      organisationId: "org-1",
      action: "stock",
      code: "P0001",
    });
  });

  it("redacts sensitive fields, including ones in the context", () => {
    const { log, lines } = capture("info");
    log
      .child({ requestId: "r", cookie: "sb-access-token=abc" })
      .error("x", { password: "hunter2", input: { date_of_birth: "1990-01-01" } });
    const raw = JSON.stringify(lines[0].entry);
    expect(raw).not.toContain("hunter2");
    expect(raw).not.toContain("1990-01-01");
    expect(raw).not.toContain("sb-access-token");
    expect(lines[0].entry).toMatchObject({ requestId: "r", password: "[redacted]" });
  });

  it("never lets callers overwrite ts, level or msg", () => {
    const { log, lines } = capture("info");
    log.info("real", { msg: "fake", level: "debug", ts: "then" });
    expect(lines[0].entry).toMatchObject({
      msg: "real",
      level: "info",
      field_msg: "fake",
      field_level: "debug",
      field_ts: "then",
    });
  });

  it("never throws, even when the sink fails", () => {
    const log = createLogger({
      level: "info",
      sink: () => {
        throw new Error("disk full");
      },
    });
    expect(() => log.error("x")).not.toThrow();
  });

  it("sends warn and error to stderr, info to stdout by default", () => {
    const out = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = createLogger({ level: "info" });
    log.info("i");
    log.warn("w");
    log.error("e");
    expect(out).toHaveBeenCalledTimes(1);
    expect(err).toHaveBeenCalledTimes(2);
    out.mockRestore();
    err.mockRestore();
  });
});

describe("helpers", () => {
  it("parses levels case-insensitively and rejects unknown ones", () => {
    expect(parseLevel(" WARN ")).toBe("warn");
    expect(parseLevel("verbose")).toBeUndefined();
    expect(parseLevel(undefined)).toBeUndefined();
  });

  it("makes unique request ids", () => {
    expect(newRequestId()).not.toBe(newRequestId());
  });
});
