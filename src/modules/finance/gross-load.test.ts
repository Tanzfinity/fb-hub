import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import type { WorkedMonth } from "./gross-profit";
import type { FinanceSetup } from "./setup";

/** The margin of an earlier month in the list is the one that the month's own page shows. */
const rpc = vi.hoisted(() => vi.fn());
const loadKeyFigures = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("./key-load", () => ({ loadKeyFigures }));
const { loadGross } = await import("./gross-load");

const ws = { organisation: { id: "org-1" } } as Workspace;
const setup = { locations: [], closed_locations: [] } as unknown as FinanceSetup;
const t = (key: string) => key;
const worked = (month: string): WorkedMonth => ({
  month,
  properties: [
    {
      location_id: "a",
      locked: false,
      late: [],
      rows: [
        {
          line: "sales_food_drink",
          area: "food_drink",
          amount_pence: 1000,
          status: "ok",
          source: "typed",
        },
        {
          line: "stock_food",
          area: "food_drink",
          amount_pence: 300,
          status: "estimate",
          source: "bills",
        },
      ],
    },
  ],
});
/** Key figures can't show the margin of these months. */
let shut: string[];
let order: string[];
beforeEach(() => {
  shut = [];
  order = [];
  rpc.mockReset().mockImplementation((_: string, a: { p_month: string }) => {
    order.push(`worked ${a.p_month}`);
    return Promise.resolve({ data: worked(a.p_month), error: null });
  });
  loadKeyFigures.mockReset().mockImplementation(async (_ws, _setup, _place, month: string) => {
    order.push(`key ${month}`);
    const now = shut.includes(month) ? { value: null, why: { key: "held" } } : { value: 700 };
    return { boxes: [{ group: "food_drink", rows: [{ key: "fbGrossProfit", now, plan: null }] }] };
  });
});
const load = (month: string) => loadGross(ws, setup, t, "a", month, "2026-12-01");
const margin = (g: { columns: { margin: number | null }[] } | null | undefined) =>
  g?.columns.at(-1)?.margin;

describe("the margins of the last months", () => {
  it("agree with the page of each month, also where that page can't show one", async () => {
    shut = ["2026-10-01"];
    const list = (await load("2026-11-01"))!.months;
    expect(list.map((m) => m.month)).toEqual([
      "2026-08-01",
      "2026-09-01",
      "2026-10-01",
      "2026-11-01",
    ]);
    for (const m of list) expect(margin(m.g)).toEqual(margin((await load(m.month))!.g));
    expect(list.map((m) => margin(m.g))).toEqual([7000, 7000, null, 7000]);
  });
  it("brings every month up to date before it is read", async () => {
    await load("2026-11-01");
    for (const m of ["2026-08-01", "2026-11-01"])
      expect(order.indexOf(`key ${m}`)).toBeLessThan(order.indexOf(`worked ${m}`));
    expect(order).toContain("key 2026-08-01");
  });
  it("a month that can't be loaded is left open, and the page still opens", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockImplementation((_: string, a: { p_month: string }) =>
      Promise.resolve(
        a.p_month === "2026-09-01"
          ? { data: null, error: { code: "XX000" } }
          : { data: worked(a.p_month), error: null },
      ),
    );
    expect((await load("2026-11-01"))!.months.map((m) => margin(m.g))).toEqual([
      7000,
      undefined,
      7000,
      7000,
    ]);
  });
});
