import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  modules: new Set<string>(["finance"]),
  aal: "aal2",
  rpc: vi.fn(),
  invoke: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), notFound: vi.fn() }));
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
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: state.rpc, functions: { invoke: state.invoke } }),
}));

const { PAGE_IS_OLD } = await import("./links");
const actions = await import("./link-figure-actions");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const say = messages.finance.links.figures;
const errors = messages.finance.errors;
const EVERY = ["finance.manage", "integrations.manage", "pay.manage"];
const USE = {
  read: ID,
  month: "2026-11-01",
  seen: "stamp",
  choices: JSON.stringify([{ location: null, key: "a1", line: "wages", area: "shared" }]),
  people: JSON.stringify({ business: 34, [ID]: null }),
};
const all = [
  ["findSplits", { link: ID }, ["finance.manage", "integrations.manage"]],
  ["saveSplit", { link: ID, seen: "s", how: "whole" }, ["finance.manage", "integrations.manage"]],
  ["readNow", { link: ID }, ["finance.manage"]],
  ["applyFigures", USE, ["finance.manage", "pay.manage"]],
] as const;
const run = (name: (typeof all)[number][0], values: Record<string, string>) => {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return actions[name]({}, fd);
};
const answers = (data: unknown) => state.invoke.mockResolvedValue({ data, error: null });

beforeEach(() => {
  state.permissions = new Set(EVERY);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  state.invoke.mockReset().mockResolvedValue({ data: null, error: new Error("down") });
});

describe("who may", () => {
  it.each(all)(
    "%s needs its permissions, two-step sign-in, Finance and its fields",
    async (name, values, needs) => {
      for (const p of needs) {
        state.permissions = new Set(EVERY.filter((x) => x !== p));
        expect((await run(name, values)).message).toBe(messages.actions.forbidden);
      }
      state.permissions = new Set(EVERY);
      state.aal = "aal1";
      expect((await run(name, values)).message).toBe(errors.twoStep);
      state.aal = "aal2";
      state.modules = new Set();
      expect((await run(name, values)).message).toBe(messages.actions.moduleOff);
      state.modules = new Set(["finance"]);
      expect((await run(name, {})).status).toBe("error");
      expect(state.rpc).not.toHaveBeenCalled();
      expect(state.invoke).not.toHaveBeenCalled();
    },
  );
});

describe("how the accounts are split", () => {
  const save = (more: Record<string, string>) => run("saveSplit", { link: ID, seen: "s", ...more });
  const sent = () => state.rpc.mock.calls.at(-1)![1].p_split;
  const split = (location: string | null) =>
    JSON.stringify({
      id: "c1",
      name: "Location",
      options: [
        { id: "o1", name: "House", location },
        { id: "o2", name: "Head office", location: null },
      ],
    });
  it("sends the chosen way and nothing of the other two", async () => {
    expect(await save({ how: "whole", one: ID, split: split(ID) })).toMatchObject({
      status: "success",
      message: say.split.saved,
    });
    expect(sent()).toEqual({});
    await save({ how: "one", one: ID, split: split(ID) });
    expect(sent()).toEqual({ location: ID });
    await save({ how: "split", one: ID, split: split(ID) });
    expect(sent()).toEqual(JSON.parse(split(ID)));
  });
  it("says what is still to choose", async () => {
    expect((await save({ how: "one", one: "" })).message).toBe(errors.splitOne);
    expect((await save({ how: "split" })).message).toBe(errors.splitWhich);
    expect((await save({ how: "split", split: "{}" })).message).toBe(errors.splitWhich);
    expect((await save({ how: "split", split: split(null) })).message).toBe(errors.splitNone);
    expect((await save({ how: "sideways" })).message).toBe(errors.splitHow);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("what Xero can split by comes from Xero, or a plain reason", async () => {
    answers({ splits: [{ id: "c1", name: "Location", options: [] }] });
    expect((await run("findSplits", { link: ID })).data).toHaveLength(1);
    answers({ error: "refused", message: "Checked 20 times today." });
    expect((await run("findSplits", { link: ID })).message).toBe("Checked 20 times today.");
    answers({ error: "failed" });
    expect((await run("findSplits", { link: ID })).message).toBe(say.split.notFound);
  });
});

describe("read now", () => {
  it.each([
    [{ read: true }, "success", say.now.done],
    [
      { error: "refused", message: "You can read them again at 14:32." },
      "error",
      "You can read them again at 14:32.",
    ],
    [{ error: "reading" }, "error", say.problem.reading],
    [{ error: "busy" }, "error", say.problem.busy],
    [{ error: "split_gone" }, "error", say.problem.split_gone],
    [{ error: "something new" }, "error", say.problem.failed],
    [null, "error", say.now.slow],
  ])("%o", async (answer, status, message) => {
    answers(answer);
    expect(await run("readNow", { link: ID })).toMatchObject({ status, message });
  });
  it("waits longer than the minute that the reading takes", async () => {
    answers({ read: true });
    await run("readNow", { link: ID });
    expect(state.invoke.mock.calls[0][1].timeout).toBeGreaterThan(60_000);
  });
});

describe("use these figures", () => {
  it("sends what the page showed, each match with its place, and the people", async () => {
    state.rpc.mockResolvedValue({ data: { imported: 3, unchanged: 0 }, error: null });
    expect(await run("applyFigures", USE)).toMatchObject({
      status: "success",
      message: "November 2026 now uses the accounts from Xero.",
      next: { href: "/app/acme/finance/profit-and-loss?month=2026-11" },
    });
    expect(state.rpc).toHaveBeenCalledWith("fin_use_read", {
      p_org: "org-1",
      p_read: ID,
      p_seen: "stamp",
      p_matches: [{ location: null, key: "a1", line: "wages", area: "shared" }],
      p_people: { business: 34, [ID]: null },
    });
  });
  it("only matches are only matches", async () => {
    state.rpc.mockResolvedValue({ data: { imported: 0, unchanged: 1, matched: 1 }, error: null });
    expect((await run("applyFigures", USE)).message).toBe(say.matchesSaved);
  });
  it("the database's own words when something changed, and never more than its words", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Look again." } });
    expect((await run("applyFigures", USE)).message).toBe("Look again.");
    state.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "wages 2100" } });
    expect((await run("applyFigures", USE)).message).not.toContain("2100");
  });
  it("says that the page is old, so that the form can show it as it is now", async () => {
    const at = async (message: string) => {
      state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message } });
      return (await run("applyFigures", USE)).data;
    };
    expect(await at("This has changed since you opened the page. Look at it again.")).toBe(
      PAGE_IS_OLD,
    );
    expect(await at("A month that is closed stays as it is.")).toBeUndefined();
  });
  it.each([
    ["choices", "no list", errors.matches],
    ["choices", JSON.stringify([{ location: null, key: "a", line: "bonus", area: null }]), null],
    ["choices", JSON.stringify([{ location: "x", key: "a", line: "wages", area: null }]), null],
    ["people", JSON.stringify({ business: 0 }), errors.people],
    ["people", JSON.stringify({ business: 1.5 }), errors.people],
    ["people", JSON.stringify({ elsewhere: 5 }), null],
  ])("refuses %s %s", async (field, value, message) => {
    const result = await run("applyFigures", { ...USE, [field]: value });
    expect(result.status).toBe("error");
    if (message) expect(result.message).toBe(message);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
