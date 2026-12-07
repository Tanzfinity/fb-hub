import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import type { PropertyScope } from "@/core/properties";
import type { PermissionKey } from "@/core/permissions";
import type { ModuleKey } from "@/core/modules";

/**
 * The overview loaders must say "failed" when a read fails (never a misleading 0), and must
 * not query what the person may not see.
 */

vi.mock("server-only", () => ({}));

type Result = { data: unknown; error: { code: string; message: string } | null };
const db = vi.hoisted(() => ({
  rpc: vi.fn<(fn: string, args: unknown) => Promise<Result>>(),
  from: vi.fn<(table: string) => unknown>(),
}));

/** A query builder whose every filter returns itself and which resolves to `result`. */
function builder(result: Result) {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "gte", "lt", "lte", "neq", "order", "limit", "range"])
    b[m] = () => b;
  b.then = (resolve: (r: Result) => unknown) => resolve(result);
  return b;
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("@/components/overview/todays-checklists", () => ({ getTodaysChecklists: vi.fn() }));
vi.mock("@/modules/pms/queries", () => ({ getFigures: vi.fn() }));
vi.mock("@/core/people", () => ({ listTeam: vi.fn() }));

const { loadApprovals, loadChecksWeek, loadEventsToday } = await import("./data");
const { countApprovals } = await import("@/components/approvals/approvals");
const { gates } = await import("./gates");

function ws(modules: ModuleKey[], permissions: PermissionKey[]): Workspace {
  return {
    user: { id: "u", email: "a@b.c", fullName: "Priya Shah", aal: "aal1", isAnonymous: false },
    organisation: { id: "org", slug: "x", name: "Oakmere", dashboard_widgets: [] },
    permissions: new Set(permissions),
    enabledModules: new Set(modules),
  } as unknown as Workspace;
}
const scope: PropertyScope = {
  mode: "one",
  current: { id: "loc", name: "Oakmere House" },
  properties: [{ id: "loc", name: "Oakmere House" }],
  locationIds: ["loc"],
};
const fail = { data: null, error: { code: "57014", message: "statement timeout" } };

beforeEach(() => {
  db.rpc.mockReset();
  db.from.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("approvals count", () => {
  const approver = () => ws(["rota"], ["rota.manage"]);

  it("countApprovals gives null (not 0) when the count cannot be read", async () => {
    db.rpc.mockResolvedValue(fail);
    expect(await countApprovals(approver())).toBeNull();
  });

  it("countApprovals gives the number when the read works", async () => {
    db.rpc.mockResolvedValue({ data: 4, error: null });
    expect(await countApprovals(approver())).toBe(4);
  });

  it("loadApprovals reports a failed read as failed", async () => {
    db.rpc.mockResolvedValue(fail);
    expect(await loadApprovals(approver())).toEqual({ data: null, error: "failed" });
  });

  it("loadApprovals gives the count when the read works", async () => {
    db.rpc.mockResolvedValue({ data: 0, error: null });
    expect(await loadApprovals(approver())).toEqual({ data: 0, error: null });
  });
});

describe("events today", () => {
  it("needs events.manage or events.sheets as well as the module", () => {
    expect(gates.events(ws(["events"], []))).toBe(false);
    expect(gates.events(ws(["events"], ["events.manage"]))).toBe(true);
    expect(gates.events(ws(["events"], ["events.sheets"]))).toBe(true);
    expect(gates.events(ws([], ["events.manage", "events.sheets"]))).toBe(false);
  });

  it("does not query events without the permission", async () => {
    expect(await loadEventsToday(ws(["events"], []), scope, "2026-12-06")).toEqual({
      data: null,
      error: "hidden",
    });
    expect(db.from).not.toHaveBeenCalled();
  });

  it("reports a failed events read as failed", async () => {
    db.from.mockReturnValue(builder(fail));
    expect(await loadEventsToday(ws(["events"], ["events.sheets"]), scope, "2026-12-06")).toEqual({
      data: null,
      error: "failed",
    });
    expect(db.from).toHaveBeenCalledWith("ev_events");
  });
});

describe("checks over the week", () => {
  const reporter = () => ws(["reporting", "daily_operations"], ["reports.view"]);

  it("reads only dashboard_checks_week: missing function means failed, no report fallback", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    expect(await loadChecksWeek(reporter(), scope, "2026-12-06")).toEqual({
      data: null,
      error: "failed",
    });
    expect(db.rpc).toHaveBeenCalledTimes(1);
    expect(db.rpc.mock.calls[0][0]).toBe("dashboard_checks_week");
  });

  it("gives on-time figures per day and category when the function answers", async () => {
    db.rpc.mockResolvedValue({
      data: [
        { day: "2026-12-06", category: "opening", due: 2, completed: 2, on_time: 1 },
        { day: "2026-12-06", category: "closing", due: 1, completed: 1, on_time: 1 },
      ],
      error: null,
    });
    const r = await loadChecksWeek(reporter(), scope, "2026-12-06");
    expect(r.error).toBeNull();
    expect(r.data?.onTime).toBe(true);
    expect(r.data?.daily.at(-1)).toEqual({ date: "2026-12-06", due: 3, completed: 3, on_time: 2 });
    expect(r.data?.categories?.opening).toEqual({ due: 2, onTime: 1 });
    expect(r.data?.total).toEqual({ due: 3, onTime: 2 });
  });
});
