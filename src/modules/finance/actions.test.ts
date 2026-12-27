import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * The real runAction and actions, with the workspace and the Supabase client faked: module, permission,
 * two-step sign-in and Zod all come before the database, and its own words reach the person. They do not
 * prove the database (supabase/tests/fin_*_test.sql does).
 */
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

const actions = await import("./actions");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const say = messages.actions;
const e = messages.finance.errors;

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
const BILL = {
  locationId: ID,
  supplier: "City Energy",
  billDate: "2026-12-04",
  line: "energy",
  net: "100",
};
const CASES = [
  ["saveBill", "finance.bills", "fin_save_bill", BILL],
  ["voidBill", "finance.bills", "fin_void_bill", { id: ID, reason: "Entered twice" }],
  [
    "saveRegularCost",
    "finance.bills",
    "fin_save_regular_cost",
    { locationId: ID, name: "Rent", line: "rent", net: "9500", from: "2026-01-01" },
  ],
  ["closeMonth", "finance.bills", "fin_set_month_status", { locationId: ID, month: "2026-11-01" }],
  ["releaseWages", "finance.bills", "fin_release_wages", { locationId: ID, month: "2026-11-01" }],
  [
    "saveClosedDays",
    "finance.bills",
    "fin_set_closed_day",
    { locationId: ID, reason: "Christmas Day", "day_2026-12-25": "on" },
  ],
  ["reopenDay", "finance.bills", "fin_set_closed_day", { locationId: ID, day: "2026-12-25" }],
  [
    "sayNothingSpent",
    "finance.bills",
    "fin_set_nothing_spent",
    { locationId: "business", month: "2026-11-01", line: "marketing" },
  ],
  ["endRegularCost", "finance.bills", "fin_end_regular_cost", { id: ID, lastMonth: "2026-12-01" }],
  [
    "saveSales",
    "finance.bills",
    "fin_save_sales",
    { locationId: ID, month: "2026-11-01", sales_rooms: "10" },
  ],
  ["saveSetupStep", "finance.manage", "fin_save_settings", { step: "year", yearStart: "4" }],
  [
    "saveSource",
    "finance.manage",
    "fin_set_source",
    { locationId: ID, figure: "stock", owner: "bills" },
  ],
  [
    "saveLine",
    "finance.manage",
    "fin_set_not_used",
    { locationId: ID, line: "rent", state: "not_used" },
  ],
] as const;

/** Runs an action; a redirect becomes its address. */
async function run(name: (typeof CASES)[number][0], values: Record<string, string>) {
  try {
    return await actions[name]({}, form(values));
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT;"))
      return { status: "redirect", message: digest.slice(14) };
    throw error;
  }
}

beforeEach(() => {
  state.permissions = new Set(["finance.view", "finance.bills", "finance.manage"]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: ID, error: null });
});

describe.each(CASES)("%s", (name, permission, fn, values) => {
  it("does nothing while Finance is off", async () => {
    state.modules = new Set();
    expect(await run(name, values)).toMatchObject({ status: "error", message: say.moduleOff });
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it(`needs ${permission}, whatever else the person has`, async () => {
    state.permissions = new Set(
      [
        "finance.view",
        "finance.bills",
        "finance.budget",
        "finance.approve_budget",
        "finance.manage",
      ].filter((p) => p !== permission),
    );
    expect(await run(name, values)).toMatchObject({ status: "error", message: say.forbidden });
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("needs two-step sign-in", async () => {
    state.aal = "aal1";
    expect(await run(name, values)).toMatchObject({ status: "error", message: e.twoStep });
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("refuses an empty form before the database sees it", async () => {
    expect((await run(name, {}))?.status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it(`calls ${fn} for this business only`, async () => {
    await run(name, { ...values, organisation_id: "org-2", p_org: "org-2" });
    expect(state.rpc.mock.calls[0][0]).toBe(fn);
    for (const [, args] of state.rpc.mock.calls) expect(args.p_org).toBe("org-1");
  });
  it("passes on the database's own words, and nothing technical", async () => {
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Reopen the month first.", details: null },
    });
    // Sales say which box it was.
    expect((await run(name, values)).message).toContain("Reopen the month first.");
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "relation private.fin_x", details: null },
    });
    expect((await run(name, values)).message).not.toContain("private.");
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "permission denied for function", details: null },
    });
    expect((await run(name, values)).message).toBe(say.forbidden);
  });
});

describe("what each one sends", () => {
  it("names the part of the form to correct", async () => {
    expect((await run("saveBill", { ...BILL, net: "12,50" })).message).toBe(e.amount);
    expect((await run("saveBill", { ...BILL, line: "agency" })).message).toBe(e.line);
  });

  it("shows what would stop counting, and saves only once it is confirmed", async () => {
    const stops = {
      bills: [],
      regular_costs: [],
      sales_months: ["2026-11-01"],
      more: 0,
      pay_costs: false,
      later: [],
    };
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Some amounts would stop.", details: JSON.stringify(stops) },
    });
    const source = { locationId: ID, figure: "sales_rooms", owner: "takings", from: "2026-06-01" };
    expect(await run("saveSource", source)).toMatchObject({ status: "error", data: stops });
    expect(state.rpc.mock.calls[0][1]).toMatchObject({
      p_confirm_stops: false,
      p_from: "2026-06-01",
    });
    state.rpc.mockResolvedValue({ data: null, error: null });
    expect(await run("saveSource", { ...source, confirm: "1" })).toMatchObject({
      status: "success",
    });
    expect(state.rpc.mock.calls[1][1]).toMatchObject({ p_confirm_stops: true });
  });

  it("sales: one call for each box that changed, and says which were saved if one is refused", async () => {
    state.rpc.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({
      data: null,
      error: { code: "22023", message: "These sales come from Events.", details: null },
    });
    const result = await run("saveSales", {
      locationId: ID,
      month: "2026-11-01",
      sales_rooms: "10",
      sales_food_drink: "",
      was_sales_food_drink: "",
      sales_events: "20",
    });
    expect(state.rpc).toHaveBeenCalledTimes(2);
    expect(state.rpc.mock.calls[0][1]).toMatchObject({
      p_figure: "sales_rooms",
      p_net_pence: 1000,
    });
    expect(result.status).toBe("error");
    expect(result.message).toContain("Event sales");
    expect(result.message).toContain("These sales come from Events.");
    expect(result.message).toContain("Room sales");
    // The boxes that were saved, so that the form does not take them for somebody else's change.
    expect(result).toMatchObject({ data: { saved: { sales_rooms: "10.00" } } });
  });

  it("a refused amount brings the page up to date, so that the newer amount is shown", async () => {
    state.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "22023", message: "Someone changed this amount.", details: null },
    });
    const result = await run("saveSales", {
      locationId: ID,
      month: "2026-11-01",
      sales_rooms: "1",
    });
    expect(result).toMatchObject({ status: "error", data: { saved: {} } });
    expect(result.message).toContain("Someone changed this amount.");
  });

  it("sends what the person had in front of them, so nothing newer is overwritten", async () => {
    await run("saveSales", {
      locationId: ID,
      month: "2026-11-01",
      sales_rooms: "10",
      was_sales_rooms: "9.50",
    });
    expect(state.rpc.mock.calls[0][1]).toMatchObject({ p_net_pence: 1000, p_was_pence: 950 });
    const seen = "2026-12-26 10:00:00.123456+00";
    await run("saveBill", { ...BILL, id: ID, seen });
    expect(state.rpc.mock.calls[1][1].p).toMatchObject({ id: ID, seen });
    await run("saveBill", { ...BILL, seen: "" });
    expect(state.rpc.mock.calls[2][1].p).not.toHaveProperty("seen");
  });

  it("a cost line that would replace later choices is asked about first", async () => {
    const later = [{ from: "2026-06-01", choice: "business_wide" }];
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Later.", details: JSON.stringify({ later }) },
    });
    const line = { locationId: ID, line: "rent", state: "used" };
    expect(await run("saveLine", line)).toMatchObject({ status: "error", data: { later } });
    expect(state.rpc.mock.calls[0][1]).toMatchObject({ p_confirm_later: false });
    await run("saveLine", { ...line, confirm: "1" });
    expect(state.rpc.mock.calls[1][1]).toMatchObject({ p_confirm_later: true });
  });

  it("a saved bill opens in the month it counts from", async () => {
    expect(await run("saveBill", { ...BILL, from: "2026-11-01", to: "2027-01-01" })).toEqual({
      status: "redirect",
      message: `/app/acme/finance/costs?month=2026-11&bill=${ID}`,
    });
  });

  describe("the set-up", () => {
    const setup = (steps_done: string[], set_up_at: string | null = null) => ({
      whole_business: true,
      settings: { steps_done, set_up_at },
    });
    const answer = (after: object) =>
      state.rpc.mockImplementation(async (fn: string) =>
        fn === "fin_setup" ? { data: after, error: null } : { data: null, error: null },
      );
    it("goes on to the first question without an answer after this one", async () => {
      answer(setup(["accounts", "year", "day"]));
      expect((await run("saveSetupStep", { step: "year", yearStart: "4" })).message).toBe(
        "/app/acme/finance/setup?step=sources",
      );
    });
    it("goes back for a question that was skipped, then is finished", async () => {
      answer(setup(["figures", "year", "day", "sources", "costs", "capex", "pay", "people"]));
      expect((await run("saveSetupStep", { step: "people" })).message).toBe(
        "/app/acme/finance/setup?step=accounts",
      );
      answer(
        setup(["accounts", "figures", "year", "day", "sources", "costs", "capex", "pay", "people"]),
      );
      expect((await run("saveSetupStep", { step: "accounts", accountsIn: "none" })).message).toBe(
        "/app/acme/finance",
      );
      expect(state.rpc.mock.calls.at(-1)).toEqual([
        "fin_save_settings",
        { p_org: "org-1", p: { set_up: true } },
      ]);
    });
    it("a later change stays where it is", async () => {
      answer(
        setup(
          ["accounts", "figures", "year", "day", "sources", "costs", "capex", "pay", "people"],
          "2026-12-26T10:00:00Z",
        ),
      );
      expect((await run("saveSetupStep", { step: "year", yearStart: "4" })).status).toBe("success");
    });
  });
});

describe("closing and reopening a month", () => {
  const values = { locationId: "business", month: "2026-11-01" };
  const run = (
    name: "closeMonth" | "releaseWages" | "reopenMonth" | "saveClosedDays",
    v: Record<string, string>,
  ) => actions[name]({}, form(v));
  beforeEach(() => {
    state.permissions = new Set(["finance.view", "finance.bills", "finance.manage"]);
    state.aal = "aal2";
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it("closes the business itself, and says when the days without takings were confirmed", async () => {
    await run("closeMonth", { ...values, confirmDays: "on" });
    expect(state.rpc).toHaveBeenCalledWith("fin_set_month_status", {
      p_org: "org-1",
      p_location: null,
      p_month: "2026-11-01",
      p_status: "locked",
      p_reason: null,
      p_confirm_missing_days: true,
      p_confirm_open_days: false,
      p_hidden: null,
    });
  });

  it("asks before wages are hidden for good, and says afterwards what was stored", async () => {
    const words = messages.finance.pl.close;
    for (const name of ["closeMonth", "releaseWages"] as const) {
      const done = name === "closeMonth" ? "closed" : "released";
      for (const [how, reason] of [
        ["hidden", "pay_changed"],
        ["partly", "few_agency"],
      ] as const) {
        const hidden = `${how} ${reason}`;
        state.rpc.mockResolvedValueOnce({
          data: null,
          error: { code: "22023", message: "Confirm.", details: `wages_hidden:${hidden}` },
        });
        const asked = await run(name, values);
        expect(asked).toMatchObject({ status: "error", data: { hidden } });
        expect(asked.message).toBeUndefined();
        const { warning } = asked.data as { warning: string };
        for (const part of [words.ask[how], messages.finance.hidden[reason], words.ask.nothing])
          expect(warning).toContain(part);
        const after = await run(name, { ...values, hidden });
        expect(state.rpc).toHaveBeenLastCalledWith(
          expect.any(String),
          expect.objectContaining({ p_hidden: hidden }),
        );
        expect(after.message).toBe(words[`${done}${how === "hidden" ? "Hidden" : "Partly"}`]);
      }
      expect((await run(name, values)).message).toBe(words[done]);
      state.rpc.mockClear();
      expect((await run(name, { ...values, hidden: "yes" })).status).toBe("error");
      expect(state.rpc).not.toHaveBeenCalled();
    }
  });

  it("reopens only with finance.manage and a reason", async () => {
    expect((await run("reopenMonth", values)).message).toBe(e.reopenReason);
    expect((await run("reopenMonth", { ...values, reason: "Late bill" })).status).toBe("success");
    state.permissions.delete("finance.manage");
    expect((await run("reopenMonth", { ...values, reason: "Late bill" })).message).toBe(
      say.forbidden,
    );
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });

  it("the database's own words reach the person", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Not yet." } });
    expect((await run("closeMonth", values)).message).toBe("Not yet.");
  });

  it("saves each closed day, and says which were saved when one fails", async () => {
    const days = {
      locationId: ID,
      reason: "Refit",
      "day_2026-11-02": "on",
      "day_2026-11-01": "on",
    };
    expect((await run("saveClosedDays", { locationId: ID, reason: "Refit" })).message).toBe(
      e.closedDays,
    );
    state.rpc
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "55P03" } });
    expect((await run("saveClosedDays", days)).message).toBe(
      `1 saved. 02/11/2026 wasn't: ${e.busy}`,
    );
    expect(state.rpc.mock.calls.map((c) => c[1].p_day)).toEqual(["2026-11-01", "2026-11-02"]);
  });
});
