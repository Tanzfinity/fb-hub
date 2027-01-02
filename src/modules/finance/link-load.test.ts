import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string, v?: Record<string, string>) =>
    [key, ...Object.values(v ?? {})].join(" "),
}));
vi.mock("@/core/tenancy", () => ({ can: () => true }));
const { loadAccountsToSort, loadLinks } = await import("./link-load");
const { loadLeftOut, loadWaiting } = await import("./link-figure-load");
const { BillsKept } = await import("./components/bills-kept");
const { LeftOutNote } = await import("./components/left-out");
const ws = { organisation: { id: "o" } } as unknown as Workspace;
const code = (value: string) => rpc.mockResolvedValue({ data: null, error: { code: value } });

describe("the pages of Finance and the accounting software", () => {
  beforeEach(() => void rpc.mockReset());
  it("work before the functions are in the database, and for who may not see them", async () => {
    for (const c of ["PGRST202", "42501"]) {
      code(c);
      expect(await loadLinks(ws)).toBeNull();
      expect(await loadWaiting(ws)).toBeNull();
      expect(await loadAccountsToSort(ws)).toEqual([]);
    }
  });
  it("a bill can be typed when nobody can say where bills are kept", async () => {
    code("57014");
    expect(await BillsKept({ ws })).toBeNull();
  });
  it("a list to pay or a purchase says so when nobody can say it, and a profit says it as well", async () => {
    code("57014");
    for (const at of ["owed", "capex"] as const)
      expect(renderToStaticMarkup(await BillsKept({ ws, at }))).toContain("keptUnknown");
    const month = { from: "2026-12-01", to: "2026-12-01" };
    expect(await loadLeftOut(ws, month)).toBeNull();
    const note = renderToStaticMarkup(await LeftOutNote({ ws, place: null, periods: [month] }));
    expect(note).toContain("links.figures.leftOutUnknownTitle");
    expect(note).toContain("links.figures.leftOutUnknown");
    // one period of two
    rpc.mockResolvedValueOnce({ data: [], error: null });
    expect(await loadLeftOut(ws, month, { from: "2025-12-01", to: "2025-12-01" })).toBeNull();
    // before its migration nothing is kept there
    code("PGRST202");
    expect(await loadLeftOut(ws, month)).toEqual([]);
    expect(await LeftOutNote({ ws, place: null, periods: [month] })).toBeNull();
    expect(await BillsKept({ ws, at: "owed" })).toBeNull();
  });
  it("every period that is shown is asked about", async () => {
    rpc.mockImplementation(async (_, o: { p_from: string }) => ({
      data: [{ location_id: null, month: o.p_from, bills: 1 }],
      error: null,
    }));
    const periods = ["2026-12-01", "2025-12-01"].map((m) => ({ from: m, to: m }));
    expect((await loadLeftOut(ws, ...periods))?.map((l) => l.month)).toEqual([
      "2026-12-01",
      "2025-12-01",
    ]);
  });
  it("the list to pay and the purchases say that bills of Xero are not among them", async () => {
    rpc.mockResolvedValue({
      data: [{ company: "c", name: "Harbour Ltd", from: "2026-12-01" }],
      error: null,
    });
    const said = async (at?: "owed" | "capex") => renderToStaticMarkup(await BillsKept({ ws, at }));
    expect(await said()).toContain("kept Harbour Ltd 01/12/2026");
    expect(await said("owed")).toContain("keptOwed Harbour Ltd 01/12/2026");
    expect(await said("capex")).toContain("keptCapex Harbour Ltd 01/12/2026");
  });
  it("another fault is never nothing connected", async () => {
    code("57014");
    await expect(loadLinks(ws)).rejects.toThrow("57014");
    await expect(loadWaiting(ws)).rejects.toThrow("57014");
  });
});
