import { describe, expect, it } from "vitest";
import { batchWord, mayUse, type Batch } from "./data";

const batch = (over: Partial<Batch>): Batch => ({
  id: "b",
  kind: "payroll",
  practice: true,
  provider: "mock_payroll",
  connected: true,
  file: false,
  from: null,
  to: null,
  at: "2026-12-05T10:00:00Z",
  by: "Olga",
  stopped_at: null,
  people: 3,
  received: 0,
  refused: 0,
  open: 0,
  cancelled: 0,
  tries: [],
  refusals: [],
  ...over,
});
const tried = (status: string, code: string | null = null) => [{ at: "", status, code }];

describe("how a batch went, in one word", () => {
  it("says received only when nothing is missing", () => {
    expect(batchWord(batch({ received: 3 }))).toBe("received");
    expect(batchWord(batch({ received: 2, refused: 1 }))).toBe("refused");
    expect(batchWord(batch({ received: 2, cancelled: 1 }))).toBe("received");
    expect(batchWord(batch({ cancelled: 3 }))).toBe("cancelled");
    expect(batchWord(batch({ received: 1, open: 2, tries: tried("failed", "timeout") }))).toBe(
      "noAnswer",
    );
  });
  it("tells waiting, not sent, stopped and a file made by hand apart", () => {
    expect(batchWord(batch({ open: 3, tries: tried("queued") }))).toBe("waiting");
    expect(batchWord(batch({ open: 3, tries: tried("failed", "config") }))).toBe("notSent");
    expect(batchWord(batch({ cancelled: 3, stopped_at: "2026-12-06" }))).toBe("stopped");
    expect(batchWord(batch({ received: 3, stopped_at: "2026-12-06" }))).toBe("received");
    expect(batchWord(batch({ open: 3, file: true, provider: null }))).toBe("made");
  });
});

describe("who may use which kind", () => {
  it("follows pay, HR and hiring", () => {
    const d = (over: object, hiring_on = true) => ({
      can: { "hr.view": false, "pay.manage": false, "hr.hire": false, ...over },
      hiring_on,
    });
    expect(mayUse(d({ "pay.manage": true }), "pension")).toBe(true);
    expect(mayUse(d({ "pay.manage": true }), "health_scheme")).toBe(false);
    expect(mayUse(d({ "hr.view": true }), "payroll")).toBe(false);
    expect(mayUse(d({ "hr.hire": true }), "job_board")).toBe(true);
    expect(mayUse(d({ "hr.hire": true }, false), "job_board")).toBe(false);
  });
});
