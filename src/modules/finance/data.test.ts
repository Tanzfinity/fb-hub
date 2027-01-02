import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import type { FinanceSetup } from "./setup";

/** The month on the start page: worked out first, then read, and never called up to date when it is not. */
const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("@/lib/supabase/fetch-all", () => ({
  fetchAll: (page: (from: number, to: number) => unknown) => page(0, 999),
}));
const { loadMonth, loadRows } = await import("./data");

const ws = { organisation: { id: "org-1" } } as Workspace;
const place = (id: string, last_month?: string) => ({ id, name: id, last_month });
const setup = (whole: boolean) =>
  ({
    whole_business: whole,
    locations: [place("a"), place("b")],
    closed_locations: [place("c", "2026-10-01")],
  }) as unknown as FinanceSetup;

const calls = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn).map((c) => c[1]);
let answers: { data: unknown; error: unknown }[];
let at: Record<string, string>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 });
  answers = [];
  at = {};
  rpc.mockReset();
  rpc.mockImplementation((fn: string, args: { p_location: string | null }) => {
    if (fn === "fin_refresh")
      return Promise.resolve(answers.shift() ?? { data: "recent", error: null });
    const none = {
      location_id: args.p_location,
      anywhere: false,
      month: "2026-11-01",
      line: "marketing",
      area: "shared",
    };
    const row = {
      location_id: args.p_location,
      area: "shared",
      line: "rent",
      status: "missing",
      source: "not_entered",
      amount_pence: 5,
      month: "2026-11-01",
      month_status: "locked",
      changed_since_lock: args.p_location === null,
      lock_missing_days: null,
      worked_out_at: at[args.p_location ?? ""] ?? "2026-12-26T10:00:00Z",
    };
    const result = {
      data: fn === "fin_missing_days" ? [] : fn === "fin_unentered" ? [none] : [row],
      error: null,
    };
    const query = Object.assign(Promise.resolve(result), {
      order: () => query,
      range: () => query,
    });
    return query;
  });
});

describe("loadMonth", () => {
  it("works the month out before it reads it, once for a whole business", async () => {
    const month = await loadMonth(ws, setup(true), "2026-11-01");
    expect(month).toMatchObject({ current: true, workedOutAt: "2026-12-26T10:00:00Z" });
    expect(rpc.mock.calls[0]).toEqual([
      "fin_refresh",
      { p_org: "org-1", p_location: null, p_month: "2026-11-01" },
    ]);
    expect(calls("fin_refresh")).toHaveLength(1);
    // No amount leaves the server.
    expect(month?.rows[0]).not.toHaveProperty("amount_pence");
    // What the budget has and nobody entered comes with it, and which places are closed.
    expect(month?.unentered.map((u) => u.line)).toEqual(["marketing"]);
    expect(month?.closed).toEqual([null]);
    expect(month?.changed).toEqual([null]);
  });

  it("asks again while another person is working it out", async () => {
    answers = [
      { data: "running", error: null },
      { data: "worked_out", error: null },
    ];
    expect((await loadMonth(ws, setup(true), "2026-11-01"))?.current).toBe(true);
    expect(calls("fin_refresh")).toHaveLength(2);
  });

  it("is not up to date when that goes on, or when it fails", async () => {
    answers = Array.from({ length: 9 }, () => ({ data: "running", error: null }));
    expect((await loadMonth(ws, setup(true), "2026-11-01"))?.current).toBe(false);
    answers = [{ data: null, error: { code: "57014" } }];
    expect((await loadMonth(ws, setup(true), "2026-11-01"))?.current).toBe(false);
  });

  it("one property after another for a manager of some, with the oldest time", async () => {
    at = { b: "2026-12-26T09:00:00Z" };
    answers = [
      { data: "recent", error: null },
      { data: null, error: { code: "57014" } },
    ];
    const month = await loadMonth(ws, setup(false), "2026-11-01");
    expect(calls("fin_refresh").map((c) => c.p_location)).toEqual(["a", "b"]);
    expect(month).toMatchObject({ current: false, workedOutAt: "2026-12-26T09:00:00Z" });
  });

  it("a property that has closed is asked about up to its last month", async () => {
    await loadMonth(ws, setup(false), "2026-10-01");
    expect(calls("fin_refresh").map((c) => c.p_location)).toEqual(["a", "b", "c"]);
    expect(calls("fin_missing_days").map((c) => c.p_location)).toEqual(["a", "b", "c"]);
  });
});

describe("loadRows", () => {
  it("works out each month in turn, then reads them together for the same place", async () => {
    const got = await loadRows(ws, "a", "2026-09-01", "2026-11-01");
    expect(calls("fin_refresh").map((c) => [c.p_location, c.p_month])).toEqual([
      ["a", "2026-09-01"],
      ["a", "2026-10-01"],
      ["a", "2026-11-01"],
    ]);
    for (const fn of ["fin_profit_and_loss", "fin_unentered"])
      expect(calls(fn)).toEqual([
        { p_org: "org-1", p_location: "a", p_from: "2026-09-01", p_to: "2026-11-01" },
      ]);
    expect(got!.rows.at(-1)).toMatchObject({
      line: "marketing",
      amountPence: null,
      status: "not_entered",
    });
    expect(got).toMatchObject({ current: true, workedOutAt: null });
    expect(got!.rows[0]).toMatchObject({ locationId: "a", line: "rent", amountPence: 5 });
    expect(got!.months[0]).toMatchObject({ status: "locked", changed: false, days: 0 });
  });

  it("reads the year of a chart in parts, one after another: months that are out of date would take too long together", async () => {
    const got = await loadRows(ws, null, "2025-11-01", "2026-10-01", false);
    expect(calls("fin_profit_and_loss").map((c) => [c.p_from, c.p_to])).toEqual([
      ["2025-11-01", "2026-01-01"],
      ["2026-02-01", "2026-04-01"],
      ["2026-05-01", "2026-07-01"],
      ["2026-08-01", "2026-10-01"],
    ]);
    expect(got!.rows.filter((r) => r.line === "rent")).toHaveLength(4);
    expect(calls("fin_unentered")).toHaveLength(1);
  });

  it("goes on after a month that fails, and says that it is not up to date", async () => {
    answers = [{ data: null, error: { code: "57014" } }];
    expect((await loadRows(ws, null, "2026-10-01", "2026-11-01"))?.current).toBe(false);
    expect(calls("fin_refresh")).toHaveLength(2);
  });
});
