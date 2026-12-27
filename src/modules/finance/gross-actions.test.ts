import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  modules: new Set<string>(["finance"]),
  aal: "aal2",
  rpc: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error(url), { digest: `NEXT_REDIRECT;${url}` });
  },
  notFound: () => {
    throw Object.assign(new Error("not found"), { digest: "NEXT_NOT_FOUND" });
  },
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      user: { aal: state.aal },
      permissions: state.permissions,
      enabledModules: state.modules,
    }),
    can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: state.rpc }) }));

const actions = await import("./gross-actions");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const say = messages.actions;
const e = messages.finance.errors;

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
const CASES = [
  [
    "saveStockValues",
    "fin_save_stock_value",
    { locationId: ID, month: "2026-11-01", start_stock_food: "9800" },
  ],
  [
    "saveFoodSplit",
    "fin_save_food_split",
    { locationId: ID, month: "2026-11-01", food: "118000", total: "180000.00" },
  ],
] as const;
const run = (name: (typeof CASES)[number][0], values: Record<string, string>) =>
  actions[name]({}, form(values));

beforeEach(() => {
  state.permissions = new Set(["finance.view", "finance.bills"]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: null, error: null });
});

describe.each(CASES)("%s", (name, fn, values) => {
  it("needs the module, finance.bills and two-step sign-in before the database sees it", async () => {
    state.modules = new Set();
    expect(await run(name, values)).toMatchObject({ status: "error", message: say.moduleOff });
    state.modules = new Set(["finance"]);
    state.permissions = new Set(["finance.view", "finance.manage"]);
    expect((await run(name, values)).status).toBe("error");
    state.permissions = new Set(["finance.view", "finance.bills"]);
    state.aal = "aal1";
    expect(await run(name, values)).toMatchObject({ status: "error", message: e.twoStep });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("calls its function for this business only, and passes on its words", async () => {
    expect((await run(name, values)).status).toBe("success");
    expect(state.rpc).toHaveBeenCalledWith(
      fn,
      expect.objectContaining({ p_org: "org-1", p_location: ID }),
    );
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "This month is closed.", details: null },
    });
    const refused = await run(name, values);
    expect(refused.status).toBe("error");
    expect(refused.message).toContain("This month is closed.");
  });
});

describe("what is sent", () => {
  it("the start is the last day of the month before, the end the last day of this one", async () => {
    await run("saveStockValues", {
      locationId: ID,
      month: "2026-02-01",
      start_stock_food: "9,800",
      was_start_stock_food: "",
      end_stock_food: "8400.50",
      was_end_stock_food: "8000.00",
      end_stock_drink: "13500",
      was_end_stock_drink: "13500.00",
    });
    expect(state.rpc.mock.calls.map((c) => c[1])).toEqual([
      {
        p_org: "org-1",
        p_location: ID,
        p_line: "stock_food",
        p_on: "2026-01-31",
        p_pence: 980_000,
        p_was_pence: null,
      },
      {
        p_org: "org-1",
        p_location: ID,
        p_line: "stock_food",
        p_on: "2026-02-28",
        p_pence: 840_050,
        p_was_pence: 800_000,
      },
    ]);
  });

  it("£0 is a value, an empty box takes the value away, and words are refused", async () => {
    await run("saveStockValues", {
      locationId: ID,
      month: "2026-11-01",
      start_stock_food: "0",
      end_stock_food: "",
      was_end_stock_food: "5.00",
    });
    expect(state.rpc.mock.calls.map((c) => c[1].p_pence)).toEqual([0, null]);
    state.rpc.mockClear();
    const bad = await run("saveStockValues", {
      locationId: ID,
      month: "2026-11-01",
      start_stock_food: "lots",
    });
    expect(bad).toMatchObject({ status: "error", message: e.stockValue });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("says which values were saved when a later one is refused", async () => {
    state.rpc.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({
      data: null,
      error: { code: "22023", message: "Someone changed this amount.", details: null },
    });
    const result = await run("saveStockValues", {
      locationId: ID,
      month: "2026-11-01",
      start_stock_food: "1",
      end_stock_food: "2",
    });
    expect(result.status).toBe("error");
    expect(result.message).toContain("Food on 31/10/2026");
    expect(result.message).toContain("Food on 30/11/2026");
    expect(result.message).toContain("Someone changed this amount.");
  });

  it("the rest of the sales is drink, and more food than sales is refused", async () => {
    const at = { locationId: ID, month: "2026-11-01", total: "180000.00" };
    await run("saveFoodSplit", { ...at, food: "118,000" });
    expect(state.rpc.mock.calls[0][1]).toEqual({
      p_org: "org-1",
      p_location: ID,
      p_month: "2026-11-01",
      p_food_pence: 11_800_000,
      p_drink_pence: 6_200_000,
    });
    await run("saveFoodSplit", { ...at, food: "" });
    expect(state.rpc.mock.calls[1][1]).toMatchObject({ p_food_pence: null, p_drink_pence: null });
    expect(await run("saveFoodSplit", { ...at, food: "190000" })).toMatchObject({
      status: "error",
      message: e.foodSales,
    });
    expect(state.rpc).toHaveBeenCalledTimes(2);
  });
});
