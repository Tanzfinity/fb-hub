import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";
import type { Preview } from "./preview";

/**
 * The real actions, file reader and matching, with the workspace and the database faked. What the database
 * itself refuses is proved in supabase/tests/fin_import_test.sql.
 */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  modules: new Set<string>(["finance"]),
  aal: "aal2",
  today: "2026-12-26",
  rpc: vi.fn(),
  check: {} as Record<string, unknown>,
  setup: { whole_business: true, lines: [{ key: "wages", section: "wages" }] },
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/time", async (original) => ({
  ...(await original<typeof import("@/core/time")>()),
  londonToday: () => state.today,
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
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: state.rpc }) }));

const actions = await import("./actions");
const { canSave, confirmation, monthsOf } = await import("./preview");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const SEEN = "0123456789abcdef";
const words = messages.finance.import;
const CSV =
  "Account,Nov 2026\nIncome\nRoom sales,500\nExpenses\nWages,200\nOdd,10\nNet profit,290\n";
const NOV = "2026-11-01";

const form = (values: Record<string, string> = {}, csv = CSV, name = "accounts.csv") => {
  const fd = new FormData();
  const all = {
    orgSlug: "acme",
    locationId: ID,
    choices: "[]",
    seen: SEEN,
    id: ID,
    onlyMonth: "not ticked against anything",
    ...values,
  };
  for (const [k, v] of Object.entries(all)) fd.set(k, v);
  fd.set("file", new File([csv], name));
  return fd;
};
/** The preview, its tick, and the save: what a person does. */
const ticked = async (values: Record<string, string> = {}, csv = CSV) => {
  const { data } = await actions.checkAccounts({}, form(values, csv));
  const { parsed, check, print } = data as Preview;
  const months = monthsOf(parsed, check, {}).months.filter(canSave);
  return confirmation(
    print,
    months.map((m) => m.month),
  );
};
const save = async (values: Record<string, string> = {}, csv = CSV) =>
  actions.importAccounts({}, form({ onlyMonth: await ticked(values, csv), ...values }, csv));
const saves = () =>
  state.rpc.mock.calls.filter(([f, a]) => f !== "fin_setup" && (f !== "fin_import" || !a.p_check));

beforeEach(() => {
  state.permissions = new Set(["finance.view", "finance.manage", "pay.manage"]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.today = "2026-12-26";
  state.check = {
    seen: SEEN,
    months: [{ month: NOV, state: "new", imported_at: null }],
    matches: [],
  };
  state.rpc.mockReset();
  state.rpc.mockImplementation(async (f: string, args: { p_check?: boolean }) => ({
    data: f === "fin_setup" ? state.setup : f === "fin_import" && args.p_check ? state.check : 1,
    error: null,
  }));
});

describe.each([
  "checkAccounts",
  "importAccounts",
  "saveMatches",
  "savePeople",
  "removeAccounts",
] as const)("%s", (name) => {
  it.each(["finance.manage", "pay.manage"])("needs %s", async (gone) => {
    state.permissions.delete(gone);
    expect(await actions[name]({}, form())).toMatchObject({ status: "error" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("needs the module and two-step sign-in", async () => {
    state.aal = "aal1";
    expect(await actions[name]({}, form())).toMatchObject({
      status: "error",
      message: messages.finance.errors.twoStep,
    });
    state.aal = "aal2";
    state.modules = new Set();
    expect(await actions[name]({}, form())).toMatchObject({ status: "error" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("checkAccounts", () => {
  it("shows the accounts and saves nothing", async () => {
    const result = await actions.checkAccounts({}, form());
    expect(result.status).toBe("success");
    expect(result.data).toMatchObject({
      file: "accounts.csv",
      parsed: {
        months: [NOV],
        accounts: [{ name: "Room sales" }, { name: "Wages" }, { name: "Odd" }],
      },
      check: { seen: SEEN },
    });
    expect(saves()).toEqual([]);
  });
  it.each([
    ["Account,Amount\nSales,1\n", "a.csv", words.file.noMonth],
    ["Account,Nov 2026\nSales,abc\n", "a.csv", /Sales/],
    [
      "January - December 2026\n,Total\nSales,1\n",
      "a.csv",
      /January - December 2026.*a file with one month/,
    ],
    ["Account,YTD\nSales,1\n", "a.csv", words.file.onlyYearToDate],
    ["x", "a.pdf", words.file.type],
    ["x", "a.xlsx", words.file.unreadable],
    ["", "a.csv", words.file.tooBig],
    ["x".repeat(701 * 1024), "a.csv", words.file.tooBig],
  ])("says what is wrong with the file (%#)", async (csv, name, message) => {
    expect(await actions.checkAccounts({}, form({}, csv, name))).toMatchObject({
      status: "error",
      message: message instanceof RegExp ? expect.stringMatching(message) : message,
    });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

it("the title's month and the chosen month are both named", async () => {
  const csv = "December 2026\nAccount,Amount\nSales,1\n";
  expect(await actions.checkAccounts({}, form({ month: NOV }, csv))).toMatchObject({
    status: "error",
    message:
      "The file says December 2026, and you chose November 2026. Choose the right month, or export the other one.",
  });
});

describe("importAccounts", () => {
  const matches = JSON.stringify([
    { key: "room sales", line: "sales_rooms", area: "shared" },
    { key: "wages", line: "wages", area: "rooms" },
    { key: "not in the file", line: "rent", area: "shared" },
  ]);
  it("saves what each account does to the profit, the matches and what was seen", async () => {
    expect(await save({ choices: matches })).toMatchObject({
      status: "success",
      message: "Accounts saved for November 2026",
    });
    expect(saves()).toHaveLength(1);
    expect(saves()[0][1]).toMatchObject({
      p_location: ID,
      p_seen: SEEN,
      p_own: { [NOV]: 29000 },
      p_accounts: [
        { key: "room sales", amounts: { [NOV]: 50000 }, assumed: false },
        { key: "wages", amounts: { [NOV]: -20000 }, assumed: false },
        { key: "odd", amounts: { [NOV]: -1000 }, assumed: false },
      ],
      p_matches: [
        { key: "room sales", line: "sales_rooms", area: "rooms" },
        { key: "wages", line: "wages", area: "rooms" },
      ],
    });
  });
  it("the number of people goes with accounts for wages, and only with those", async () => {
    await save({ choices: matches, people: "12" });
    expect(saves()[0][1].p_people).toBe(12);
    await save({ choices: matches, people: "" });
    expect(saves()[1][1].p_people).toBeNull();
    await save({ choices: "[]", people: "12" });
    expect(saves()[2][1].p_people).toBeNull();
    expect(await save({ choices: matches, people: "0" })).toMatchObject({
      status: "error",
      message: messages.finance.errors.people,
    });
  });
  it("the number can be saved later, or taken away", async () => {
    state.rpc.mockClear();
    expect(await actions.savePeople({}, form({ people: "7" }))).toMatchObject({
      status: "success",
      message: words.peopleSaved,
    });
    await actions.savePeople({}, form({ people: "" }));
    expect(state.rpc.mock.calls).toEqual([
      ["fin_set_import_people", { p_org: "org-1", p_import: ID, p_people: 7, p_seen: SEEN }],
      ["fin_set_import_people", { p_org: "org-1", p_import: ID, p_people: null, p_seen: SEEN }],
    ]);
  });
  it("the whole business has no property", async () => {
    await save({ choices: matches, locationId: "business" });
    expect(saves()[0][1].p_location).toBeNull();
  });
  it("a difference, or no total to compare with, has to be confirmed", async () => {
    for (const csv of [CSV.replace("290", "300"), CSV.replace("Net profit,290\n", "")]) {
      expect(await save({}, csv)).toMatchObject({
        status: "error",
        message: words.confirmDifference,
      });
      expect(saves()).toEqual([]);
      expect(await save({ accept: "on" }, csv)).toMatchObject({
        status: "success",
      });
      state.rpc.mockClear();
    }
  });
  it("no upload at all is saved without the tick that it is one month", async () => {
    const two = "Account,Oct 2026,Nov 2026\nRoom sales,500,400\nWages,200,210\n";
    const files = [CSV, `Year to date\n${CSV}`, "November 2026\nAccount,Amount\nSales,5\n", two];
    for (const csv of files)
      for (const onlyMonth of ["", " "])
        expect(
          await actions.importAccounts({}, form({ onlyMonth, accept: "on" }, csv)),
        ).toMatchObject({ status: "error", message: words.confirmMonth });
    // only the matches are new, or nothing at all
    state.check.months = [{ month: NOV, state: "same", imported_at: "2026-12-01T10:00:00Z" }];
    for (const choices of [matches, "[]"])
      expect(await actions.importAccounts({}, form({ onlyMonth: "", choices }))).toMatchObject({
        message: words.confirmMonth,
      });
    expect(saves()).toEqual([]);
  });
  describe("the tick holds for what the preview named, and nothing else", () => {
    const DEC = "2026-12-01";
    const two = "Account,Nov 2026,Dec 2026\nIncome\nSales,100,300\nNet profit,100,300\n";
    const both = {
      seen: SEEN,
      months: [NOV, DEC].map((month) => ({ month, state: "new", imported_at: null })),
      matches: [],
    };
    const refused = { status: "error", message: words.changedSince };
    it("not another month, file or place", async () => {
      state.check = both;
      const onlyMonth = await ticked({ month: NOV }, two);
      const other = `Year to date\n${two}`;
      for (const [values, csv] of [
        [{ month: DEC }, two],
        [{ month: "" }, two],
        [{ month: NOV }, other],
        [{ month: NOV, locationId: "business" }, two],
        [{ month: NOV, locationId: "1d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f" }, two],
      ] as const)
        expect(await actions.importAccounts({}, form({ ...values, onlyMonth }, csv))).toMatchObject(
          refused,
        );
      expect(saves()).toEqual([]);
      expect(await actions.importAccounts({}, form({ month: NOV, onlyMonth }, two))).toMatchObject({
        status: "success",
        message: "Accounts saved for November 2026",
      });
      expect(saves()[0][1].p_accounts[0].amounts).toEqual({ [NOV]: 10000 });
    });
    it("not a month that started after the check", async () => {
      const csv = "Account,Dec 2026,Jan 2027\nIncome\nSales,1,2\nNet profit,1,2\n";
      state.today = "2026-12-31";
      state.check = { ...both, months: [{ month: DEC, state: "new", imported_at: null }] };
      const onlyMonth = await ticked({}, csv);
      state.today = "2027-01-01";
      expect(await actions.importAccounts({}, form({ onlyMonth }, csv))).toMatchObject(refused);
      expect(saves()).toEqual([]);
    });
    it("not when a month was unlocked or locked since", async () => {
      const locked = [{ ...both.months[0], state: "locked" }, both.months[1]];
      for (const [then, now] of [
        [both.months, locked],
        [locked, both.months],
      ]) {
        state.check = { ...both, months: then };
        const onlyMonth = await ticked({}, two);
        state.check = { ...both, months: now };
        expect(await actions.importAccounts({}, form({ onlyMonth }, two))).toMatchObject(refused);
      }
      expect(saves()).toEqual([]);
    });
    it("not a value that says nothing", async () => {
      const onlyMonth = await ticked();
      for (const bad of ["on", "1", "x", NOV, `:${NOV}`, onlyMonth.split(":")[0], `${onlyMonth},`])
        expect(await actions.importAccounts({}, form({ onlyMonth: bad }))).toMatchObject(refused);
      expect(await actions.importAccounts({}, form({ onlyMonth: "" }))).toMatchObject({
        status: "error",
        message: words.confirmMonth,
      });
      expect(saves()).toEqual([]);
    });
  });
  it("amounts cut at their comma stop the file, by name", async () => {
    const csv = "Account,Oct 2026,Nov 2026\nRoom sales,1,200,1,300\n";
    expect(await actions.checkAccounts({}, form({}, csv))).toMatchObject({
      status: "error",
      message: words.file.splitAmounts.replace("{names}", "Room sales"),
    });
  });
  it("a row that may be a total has to be answered, and only such a row can be taken out", async () => {
    const csv = CSV.replace("Odd,10\nNet profit,290\n", "Odd,10\nTotal Gas & Power,40\n");
    const send = (answers: string) => save({ accept: "on", answers }, csv);
    for (const bad of ["{}", '{"odd":"total"}'])
      expect(await send(bad)).toMatchObject({ status: "error", message: words.answerFirst });
    expect(
      await actions.importAccounts({}, form({ answers: '{"total gas & power":"maybe"}' }, csv)),
    ).toMatchObject({ status: "error" });
    expect(saves()).toEqual([]);
    expect(await send('{"total gas & power":"total","odd":"total"}')).toMatchObject({
      status: "success",
    });
    expect(saves()[0][1].p_accounts.map((a: { key: string }) => a.key)).toEqual([
      "room sales",
      "wages",
      "odd",
    ]);
  });
  it("is refused when something changed since the check", async () => {
    state.check.seen = "fedcba9876543210";
    expect(await save({ choices: matches })).toMatchObject({
      status: "error",
      message: words.changedSince,
    });
    expect(saves()).toEqual([]);
  });
  it("the same accounts again change nothing", async () => {
    state.check.months = [{ month: NOV, state: "same", imported_at: "2026-12-01T10:00:00Z" }];
    state.check.seen = "fedcba9876543210";
    expect(await save()).toMatchObject({
      status: "success",
      message: words.nothingChanged,
    });
    expect(saves()).toEqual([]);
  });
  it("leaves a locked month out, and says so when there is no other", async () => {
    state.check.months = [{ month: NOV, state: "locked", imported_at: null }];
    expect(await save()).toMatchObject({
      status: "error",
      message: words.noneOpen,
    });
    const two = "Account,Oct 2026,Nov 2026\nIncome\nSales,1,2\nNet profit,1,2\n";
    state.check.months = [
      { month: "2026-10-01", state: "locked", imported_at: null },
      { month: NOV, state: "replaces", imported_at: null },
    ];
    await save({}, two);
    expect(saves()[0][1].p_accounts[0].amounts).toEqual({ [NOV]: 200 });
  });
  it("refuses matches that are not real, before the database", async () => {
    for (const bad of ["x", "[1]", '[{"key":"a","line":"memo_waste","area":"shared"}]'])
      expect(await actions.importAccounts({}, form({ choices: bad }))).toMatchObject({
        status: "error",
      });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

it("the database's own words reach the person", async () => {
  state.rpc.mockResolvedValue({
    data: null,
    error: { code: "22023", message: "Someone changed these accounts." },
  });
  expect(await actions.saveMatches({}, form())).toMatchObject({
    status: "error",
    message: "Someone changed these accounts.",
  });
});
