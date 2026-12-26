import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * The budget actions, tested as actions.test.ts does. The real runAction and actions, with the workspace and the Supabase client faked: module, permission,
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

const actions = await import("./budget-actions");
const { bringUpToDate } = await import("./data");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const say = messages.actions;
const e = messages.finance.errors;
const b = messages.finance.budgets;
const twelve = (name: (i: number) => string, value: string) =>
  Object.fromEntries(Array.from({ length: 12 }, (_, i) => [name(i), value]));

type Values = Record<string, string | File>;
function form(values: Values) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
const START = { locationId: ID, year: "2027", name: "Budget 2027", from: "empty" };
const LINE = {
  id: ID,
  area: "shared",
  line: "rent",
  how: "typed",
  seen: "4",
  ...twelve((i) => `m${i}`, "100"),
};
const CASES = [
  ["startBudget", "finance.budget", "fin_start_budget", START],
  ["saveBudgetLine", "finance.budget", "fin_save_budget_lines", LINE],
  [
    "saveBudgetAssumptions",
    "finance.budget",
    "fin_save_budget_assumptions",
    { id: ID, name: "Budget", seen: "0", price_rise: "4", price_rise_from: "2027-04-01" },
  ],
  [
    "saveBudgetPurchase",
    "finance.budget",
    "fin_save_budget_purchase",
    { id: ID, name: "Oven", month: "2027-03-01", area: "food_drink", amount: "14,000" },
  ],
  ["askBudgetPart", "finance.budget", "fin_ask_budget_part", { id: ID, who: `rooms|${ID}|${ID}` }],
  [
    "readyBudgetPart",
    "finance.budget",
    "fin_ready_budget_part",
    { id: ID, area: "rooms", ready: "1", seen: "5" },
  ],
  ["moveBudget", "finance.approve_budget", "fin_move_budget", { id: ID, to: "approve", seen: "5" }],
  ["deleteBudget", "finance.budget", "fin_delete_budget", { id: ID, seen: "5" }],
  ["budgetToRota", "finance.budget", "fin_budget_to_rota", { id: ID }],
] as const;

async function run(name: Exclude<keyof typeof actions, never>, values: Values) {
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
  state.permissions = new Set([
    "finance.view",
    "finance.budget",
    "finance.approve_budget",
    "pay.manage",
  ]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: ID, error: null });
});

describe.each(CASES)("%s", (name, permission, fn, values) => {
  it("needs the module, the permission and two-step sign-in before the database sees it", async () => {
    state.modules = new Set();
    expect(await run(name, values)).toMatchObject({ status: "error", message: say.moduleOff });
    state.modules = new Set(["finance"]);
    state.permissions.delete(permission);
    expect(await run(name, values)).toMatchObject({ status: "error", message: say.forbidden });
    state.permissions.add(permission);
    state.aal = "aal1";
    expect(await run(name, values)).toMatchObject({ status: "error", message: e.twoStep });
    state.aal = "aal2";
    expect((await run(name, {}))?.status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it(`calls ${fn} for this business only, and passes on its words`, async () => {
    await run(name, { ...values, organisation_id: "org-2", p_org: "org-2" });
    expect(state.rpc.mock.calls[0][0]).toBe(fn);
    expect(state.rpc.mock.calls[0][1].p_org).toBe("org-1");
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Not now.", details: null },
    });
    expect((await run(name, values)).message).toBe("Not now.");
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "private.fin_x", details: null },
    });
    expect((await run(name, values)).message).not.toContain("private.");
  });
});

describe("what each one sends", () => {
  const sent = () => state.rpc.mock.calls.at(-1)![1];

  it("a line whole, in pence, with an empty month as not filled in and never £0", async () => {
    await run("saveBudgetLine", { ...LINE, m0: "1,234.50", m1: "", m2: "-20" });
    expect(sent()).toMatchObject({ p_id: ID, p_replace_hidden: false });
    expect(sent().p_lines).toEqual([
      {
        area: "shared",
        line: "rent",
        seen: 4,
        how: "typed",
        months: [123_450, null, -2_000, ...Array(9).fill(10_000)],
      },
    ]);
    expect((await run("saveBudgetLine", { ...LINE, m3: "12,50" })).message).toBe(e.budgetAmount);
  });
  it("replaces wages that can't be seen only when the person ticks it", async () => {
    await run("saveBudgetLine", { ...LINE, line: "wages", replace: "1" });
    expect(sent().p_replace_hidden).toBe(true);
  });
  it("a share, drivers, and a new line that nobody has read before", async () => {
    await run("saveBudgetLine", {
      id: ID,
      area: "food_drink",
      line: "stock_food",
      how: "share",
      share: "28.5",
      seen: "",
    });
    expect(sent().p_lines).toEqual([
      { area: "food_drink", line: "stock_food", seen: null, how: "share", share_bp: 2_850 },
    ]);
    const rooms = {
      id: ID,
      area: "rooms",
      line: "sales_rooms",
      how: "drivers",
      seen: "1",
      ...twelve((i) => `rooms_available_${i}`, "40"),
      ...twelve((i) => `rooms_sold_bp_${i}`, "72.5"),
      ...twelve((i) => `room_rate_${i}`, "95.55"),
    };
    await run("saveBudgetLine", rooms);
    expect(sent().p_lines[0].drivers).toEqual({
      rooms_available: Array(12).fill(40),
      rooms_sold_bp: Array(12).fill(7_250),
      room_rate: Array(12).fill(9_555),
    });
    expect((await run("saveBudgetLine", { ...rooms, rooms_sold_bp_3: "101" })).message).toBe(
      e.percent,
    );
    expect((await run("saveBudgetLine", { ...rooms, rooms_available_3: "4.5" })).message).toBe(
      e.budgetCount,
    );
    expect((await run("saveBudgetLine", { ...rooms, line: "rent" })).status).toBe("error");
  });
  it("pay only from a form that has it", async () => {
    const base = { id: ID, name: "Budget", seen: "7", people: "12" };
    await run("saveBudgetAssumptions", { ...base, energy_rise: "0" });
    expect(sent().p).toEqual({ name: "Budget", seen: 7, energy_rise_bp: null });
    await run("saveBudgetAssumptions", { ...base, pay_rise: "4", pay_rise_from: "2027-04-01" });
    expect(sent().p).toEqual({
      name: "Budget",
      seen: 7,
      pay_rise_bp: 400,
      pay_rise_from: "2027-04-01",
      wage_people: 12,
    });
    expect(
      (await run("saveBudgetAssumptions", { ...base, pay_rise: "4", pay_rise_from: "" })).message,
    ).toBe(e.riseFrom);
  });
  it("sending and taking back need the permission to draft, returning and approving the one to approve", async () => {
    state.permissions = new Set(["finance.budget"]);
    await run("moveBudget", { id: ID, to: "send", seen: "5" });
    expect(sent().p_to).toBe("sent");
    await run("moveBudget", { id: ID, to: "takeBack", seen: "5" });
    expect(sent()).toMatchObject({ p_to: "draft", p_reason: null });
    for (const to of ["return", "approve", "anything"])
      expect((await run("moveBudget", { id: ID, to, seen: "5" })).message).toBe(say.forbidden);
    state.permissions = new Set(["finance.approve_budget"]);
    await run("moveBudget", {
      id: ID,
      to: "approve",
      seen: "5",
      confirm: "1",
      reason: "New prices",
    });
    expect(sent()).toMatchObject({ p_to: "approved", p_reason: "New prices", p_confirm: true });
    await run("moveBudget", { id: ID, to: "approve", seen: "5" });
    expect(sent().p_confirm).toBe(false);
  });
  it("the Rota gets nothing without pay access, and keeps its own budgets unless the person ticks it", async () => {
    await run("budgetToRota", { id: ID });
    expect(sent()).toMatchObject({ p_accept: true, p_replace: false });
    state.rpc.mockClear();
    state.permissions.delete("pay.manage");
    expect((await run("budgetToRota", { id: ID })).message).toBe(say.forbidden);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("stops asking when nobody is named, and opens the new budget", async () => {
    await run("askBudgetPart", { id: ID, who: "rooms" });
    expect(sent()).toMatchObject({ p_area: "rooms", p_department: null, p_person: null });
    expect((await run("askBudgetPart", { id: ID, who: "rooms|x|y" })).message).toBe(e.budgetPerson);
    expect((await run("startBudget", START)).message).toContain(`/app/acme/finance/budgets/${ID}`);
    expect((await run("startBudget", { ...START, locationId: "business" })).status).toBe(
      "redirect",
    );
    expect(sent().p.location_id).toBeNull();
  });
  it("works out the months it starts from first, and none that has not ended", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-26T12:00:00Z"), toFake: ["Date"] });
    state.rpc.mockImplementation(async (fn: string) =>
      fn === "fin_setup"
        ? { data: { settings: { year_start_month: 1 } }, error: null }
        : { data: fn === "fin_refresh" ? "recent" : ID, error: null },
    );
    await run("startBudget", { ...START, from: "year_before" });
    const months = state.rpc.mock.calls
      .filter(([fn]) => fn === "fin_refresh")
      .map(([, a]) => a.p_month);
    expect(months).toHaveLength(12);
    expect([months[0], months[10], months[11]]).toEqual(["2026-01-01", "2026-11-01", "2025-12-01"]);
    vi.useRealTimers();
    expect(bringUpToDate).toBeTypeOf("function");
  });
});

describe("importBudget", () => {
  const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}-01`);
  const names = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const lines = (line: string, over: object) =>
    months.map((month) => ({
      area: "shared",
      line,
      month,
      amount_pence: 10_000,
      base_pence: 10_000,
      status: "ok",
      source: "budget",
      how: "typed",
      share_bp: null,
      revision: 3,
      mine: false,
      ...over,
    }));
  const budget = {
    id: ID,
    year_start: "2027-01-01",
    lines: [
      ...lines("rent", {}),
      ...lines("wages", { amount_pence: null, base_pence: null, status: "hidden" }),
    ],
  };
  const file = (rent: string[], more = "") =>
    new File(
      [
        [
          "Budget 2027",
          "",
          "Lines as typed",
          `Part,Line,${names.map((n) => `${n} 2027`).join(",")}`,
          `Shared,${messages.finance.lines.rent.includes(",") ? `"${messages.finance.lines.rent}"` : messages.finance.lines.rent},${rent.join(",")}`,
          `Shared,${messages.finance.lines.wages},${Array(12).fill("Hidden").join(",")}`,
          more,
          "",
          "Month by month",
          "Line,January 2027",
          "Total sales,5",
        ].join("\r\n"),
      ],
      "budget.csv",
      { type: "text/csv" },
    );
  beforeEach(() =>
    state.rpc.mockImplementation(async (fn: string) => ({
      data: fn === "fin_budget" ? budget : null,
      error: null,
    })),
  );

  it("saves only what changed, and never touches hidden wages", async () => {
    const r = await run("importBudget", {
      id: ID,
      file: file(["120.50", ...Array(11).fill("100.00")]),
    });
    expect(r.message).toContain("1 line changed");
    const [fn, args] = state.rpc.mock.calls.at(-1)!;
    expect(fn).toBe("fin_save_budget_lines");
    expect(args.p_lines).toEqual([
      {
        area: "shared",
        line: "rent",
        seen: 3,
        how: "typed",
        months: [12_050, ...Array(11).fill(10_000)],
      },
    ]);
    expect(args.p_replace_hidden).toBeUndefined();
  });
  it("saves nothing when nothing is different, or a row is not known", async () => {
    expect(
      (await run("importBudget", { id: ID, file: file(Array(12).fill("100.00")) })).message,
    ).toBe(b.import.nothing);
    const r = await run("importBudget", {
      id: ID,
      file: file(Array(12).fill("5.00"), "Shared,Flowers,1"),
    });
    expect(r).toMatchObject({ status: "error" });
    expect(r.message).toContain("Shared, Flowers");
    const split = file(["1,200.00", ...Array(11).fill("100.00")]);
    expect((await run("importBudget", { id: ID, file: split })).message).toBe(b.import.unquoted);
    expect(state.rpc.mock.calls.map(([fn]) => fn)).not.toContain("fin_save_budget_lines");
  });
});

describe("a page that has gone stale", () => {
  it.each([
    ["moveBudget", { id: ID, to: "approve" }],
    ["moveBudget", { id: ID, to: "return", reason: "Too high" }],
    ["deleteBudget", { id: ID }],
  ] as const)(
    "%s says which revision the person was shown, or goes no further",
    async (name, values) => {
      await run(name, { ...values, seen: "12" });
      expect(state.rpc.mock.calls[0][1].p_seen).toBe(12);
      state.rpc.mockClear();
      expect((await run(name, values)).message).toBe(e.stale);
      expect(state.rpc).not.toHaveBeenCalled();
    },
  );
  it("a part without lines has no revision", async () => {
    await run("readyBudgetPart", { id: ID, area: "rooms", ready: "1", seen: "" });
    expect(state.rpc.mock.calls[0][1].p_seen).toBeNull();
  });
});
