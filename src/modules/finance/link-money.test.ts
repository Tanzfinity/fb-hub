import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { moneyNotices } from "./link-money";
import type { CompanyLink } from "./links";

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
const { saveLinkBank, saveLinkBills } = await import("./link-money-actions");

const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const SEEN = "2027-01-04 10:00:00+00";
const say = messages.finance.links.money;
type Action = typeof saveLinkBank;
const run = (action: Action, values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orgSlug: "acme", link: ID, seen: SEEN, ...values }))
    fd.set(k, v);
  return action({}, fd);
};
const sent = () => state.rpc.mock.calls.map(([name, args]) => [name, args.p_options]);

beforeEach(() => {
  state.permissions = new Set(["finance.manage", "integrations.manage"]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset().mockResolvedValue({ data: "later", error: null });
  state.invoke.mockReset().mockResolvedValue({ data: { read: true }, error: null });
});

describe("where the bank balances and the bills come from", () => {
  const on = { bills: "provider", from: "2026-12-01" };
  it("needs both permissions, Finance, and two-step sign-in", async () => {
    const no = async () => {
      for (const r of [await run(saveLinkBank, { on: "yes" }), await run(saveLinkBills, on)])
        expect(r.status).toBe("error");
    };
    for (const p of ["finance.manage", "integrations.manage"]) {
      state.permissions = new Set([p]);
      await no();
    }
    state.permissions = new Set(["finance.manage", "integrations.manage"]);
    state.aal = "aal1";
    await no();
    state.aal = "aal2";
    state.modules = new Set();
    await no();
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("changes only what was asked, with the version that was on the page, and reads at once", async () => {
    expect((await run(saveLinkBank, { on: "yes" })).message).toBe(say.savedRead);
    expect((await run(saveLinkBills, on)).message).toBe(say.savedRead);
    expect(sent()).toEqual([
      ["fin_link_options", { reads_bank: true }],
      ["fin_link_options", { bills_in: "provider", bills_from: "2026-12-01" }],
    ]);
    expect(state.rpc.mock.calls[0][1]).toMatchObject({ p_org: "org-1", p_link: ID, p_seen: SEEN });
    expect(state.invoke).toHaveBeenCalledWith(
      "fin-accounts",
      expect.objectContaining({ body: { action: "read", org: "org-1", link: ID } }),
    );
  });
  it("is saved also when Xero can't be read now", async () => {
    state.invoke.mockResolvedValue({ data: null, error: new Error("down") });
    expect(await run(saveLinkBank, { on: "yes" })).toMatchObject({
      status: "success",
      message: say.savedLater,
    });
  });
  it("switching back asks nothing of Xero, and needs no day", async () => {
    expect((await run(saveLinkBank, { on: "no" })).message).toBe(say.savedBankOff);
    expect((await run(saveLinkBills, { bills: "taventra" })).message).toBe(say.savedBillsHere);
    expect(sent()).toEqual([
      ["fin_link_options", { reads_bank: false }],
      ["fin_link_options", { bills_in: "taventra" }],
    ]);
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("asks for the day, and shows the database's own words", async () => {
    for (const from of ["", "01/12/2026"])
      expect((await run(saveLinkBills, { bills: "provider", from })).message).toBe(say.chooseDay);
    expect((await run(saveLinkBills, { bills: "other" })).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Look again." } });
    expect((await run(saveLinkBills, on)).message).toBe("Look again.");
    expect(state.invoke).not.toHaveBeenCalled();
  });
});

describe("moneyNotices", () => {
  const link = (over: Partial<CompanyLink>): CompanyLink => ({
    id: ID,
    provider: "xero",
    external_name: "Acme",
    status: "connected",
    connected_at: "2027-01-01T10:00:00Z",
    connected_by: null,
    checked_at: null,
    lost_at: null,
    checks_left: 5,
    seen: SEEN,
    reads_bank: true,
    bills_in: "provider",
    bills_from: "2026-12-01",
    sign_in_for: [],
    bank_read_at: "2027-01-04T03:00:00Z",
    bank_problem: null,
    bills_read_at: "2027-01-04T03:00:00Z",
    bills_problem: null,
    ...over,
  });
  it("nothing when all is read", () => expect(moneyNotices(link({}))).toEqual([]));
  it("signing in comes before a problem of the same thing", () => {
    expect(moneyNotices(link({ sign_in_for: ["bank"], bank_problem: "permission" }))).toEqual([
      "signInBank",
    ]);
    expect(moneyNotices(link({ sign_in_for: ["bank", "bills"] }))).toEqual(["signInBoth"]);
    expect(moneyNotices(link({ sign_in_for: ["bills"], bank_problem: "unreadable" }))).toEqual([
      "signInBills",
      "bankUnreadable",
    ]);
  });
  it("a problem is told only of what is switched on, and every one has words", () => {
    const bad = { bank_problem: "permission", bills_problem: "unreadable" } as const;
    expect(moneyNotices(link(bad))).toEqual(["bankPermission", "billsUnreadable"]);
    expect(moneyNotices(link({ ...bad, reads_bank: false, bills_in: "taventra" }))).toEqual([]);
    for (const key of [
      "signInBank",
      "signInBills",
      "signInBoth",
      "bankPermission",
      "bankUnreadable",
      "billsPermission",
      "billsUnreadable",
    ])
      expect(say.notice).toHaveProperty(key);
  });
});
