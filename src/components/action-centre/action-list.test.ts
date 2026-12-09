import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

/**
 * The Action Centre list is read once per request. A failed read (for example a statement
 * timeout) gives null, so the page says it could not load instead of "nothing needs
 * attention". A statement timeout is tried once more after a short pause (09/12/2026), never
 * twice, and other errors are not retried.
 */

vi.mock("server-only", () => ({}));

type Result = { data: unknown[] | null; error: { code: string; message: string } | null };
const db = vi.hoisted(() => ({ rpc: vi.fn<(fn: string, args: unknown) => unknown>() }));

/** A query builder whose filters return itself and which resolves to `result`. */
function builder(result: Result) {
  const b: Record<string, unknown> = {};
  for (const m of ["order", "range"]) b[m] = () => b;
  b.then = (resolve: (r: Result) => unknown) => resolve(result);
  return b;
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn() }));

const { getActionItems } = await import("./action-list");

let n = 0;
function ws(): Workspace {
  // A new workspace object each time, so React's per-request cache never shares a result.
  n += 1;
  return { organisation: { id: `org-${n}` } } as unknown as Workspace;
}

beforeEach(() => {
  db.rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("getActionItems", () => {
  it("after a statement timeout, tries once more after a pause and shows the rows", async () => {
    vi.useFakeTimers();
    const rows = [{ kind: "task_overdue", ref_id: "a" }];
    db.rpc
      .mockImplementationOnce(() =>
        builder({ data: null, error: { code: "57014", message: "statement timeout" } }),
      )
      .mockImplementation(() => builder({ data: rows, error: null }));
    const p = getActionItems(ws());
    await vi.advanceTimersByTimeAsync(2000);
    expect(await p).toEqual(rows);
    expect(db.rpc).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("gives null when the second try also times out, and stops there", async () => {
    vi.useFakeTimers();
    db.rpc.mockImplementation(() =>
      builder({ data: null, error: { code: "57014", message: "statement timeout" } }),
    );
    const p = getActionItems(ws());
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p).toBeNull();
    expect(db.rpc).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("gives null for any other failed read, once", async () => {
    db.rpc.mockImplementation(() =>
      builder({ data: null, error: { code: "42501", message: "permission denied" } }),
    );
    expect(await getActionItems(ws())).toBeNull();
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });

  it("gives the rows when the read works", async () => {
    const rows = [{ kind: "task_overdue", ref_id: "a" }];
    db.rpc.mockImplementation(() => builder({ data: rows, error: null }));
    expect(await getActionItems(ws())).toEqual(rows);
    expect(db.rpc).toHaveBeenCalledWith("action_centre", { p_org: expect.any(String) });
  });
});
