import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { moneyNotices, sendNotices } from "./link-money";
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
const { saveLinkMoney, sortAccounts } = await import("./link-money-actions");

const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const SEEN = "2027-01-04 10:00:00+00";
const say = messages.finance.links.money;
const HERE = { bank: "no", bankWas: "no", bills: "taventra", billsWas: "taventra", fromWas: "" };
const THERE = {
  bank: "yes",
  bankWas: "yes",
  bills: "provider",
  billsWas: "provider",
  from: "2026-12-01",
  fromWas: "2026-12-01",
};
const run = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orgSlug: "acme", link: ID, seen: SEEN, ...values }))
    fd.set(k, v);
  return saveLinkMoney({}, fd);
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
  const both = { ...HERE, bank: "yes", bills: "provider", from: "2026-12-01" };
  it("needs both permissions, Finance, and two-step sign-in", async () => {
    const no = async () => expect((await run(both)).status).toBe("error");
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
  it("saves both at once with the version on the page, and reads once: a second reading has to wait", async () => {
    expect((await run(both)).message).toBe(say.savedRead);
    expect(sent()).toEqual([
      ["fin_link_options", { reads_bank: true, bills_in: "provider", bills_from: "2026-12-01" }],
    ]);
    expect(state.rpc.mock.calls[0][1]).toMatchObject({ p_org: "org-1", p_link: ID, p_seen: SEEN });
    expect(state.invoke).toHaveBeenCalledTimes(1);
    expect(state.invoke).toHaveBeenCalledWith(
      "fin-accounts",
      expect.objectContaining({ body: { action: "read", org: "org-1", link: ID } }),
    );
  });
  it("sends only what changed: an old first day is not asked again", async () => {
    await run({ ...THERE, bank: "no" });
    await run({ ...THERE, from: "2026-11-01" });
    await run({ ...HERE, bank: "yes" });
    expect(sent().map(([, o]) => o)).toEqual([
      { reads_bank: false },
      { bills_in: "provider", bills_from: "2026-11-01" },
      { reads_bank: true },
    ]);
  });
  it("nothing changed: nothing is sent or read", async () => {
    for (const same of [HERE, THERE]) expect((await run(same)).message).toBe(say.saved);
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("is saved also when Xero can't be read now", async () => {
    state.invoke.mockResolvedValue({ data: null, error: new Error("down") });
    expect(await run(both)).toMatchObject({ status: "success", message: say.savedLater });
  });
  it("read a moment ago: saved, and when it can be read again, not that Xero failed", async () => {
    const message = "The accounts were read a moment ago. You can read them again at 10:20.";
    state.invoke.mockResolvedValue({ data: { error: "refused", message }, error: null });
    expect(await run(both)).toMatchObject({ status: "success", message: `Saved. ${message}` });
  });
  it("switching back asks nothing of Xero, and needs no day", async () => {
    expect((await run({ ...THERE, bank: "no" })).message).toBe(say.saved);
    expect((await run({ ...THERE, bills: "taventra", from: "" })).message).toBe(say.savedBillsHere);
    expect(sent()[1]).toEqual(["fin_link_options", { bills_in: "taventra" }]);
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("asks for the day, and shows the database's own words", async () => {
    for (const from of ["", "01/12/2026"])
      expect((await run({ ...both, from })).message).toBe(say.chooseDay);
    expect((await run({ ...both, bills: "other" })).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Look again." } });
    expect((await run(both)).message).toBe("Look again.");
    expect(state.invoke).not.toHaveBeenCalled();
  });
});

describe("which typed account is which one in Xero", () => {
  const [A, B, X] = ["a", "b", "c"].map((c) => ID.replace(/^./, c));
  const answer = (values: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ orgSlug: "acme", company: ID, ...values })) fd.set(k, v);
    return sortAccounts({}, fd);
  };
  const all = { [`is_${A}`]: X, [`is_${B}`]: "not" };
  it("needs the right to the cash flow and two-step sign-in, not the right to connect", async () => {
    expect((await answer(all)).status).toBe("error");
    state.permissions = new Set(["finance.cash"]);
    state.aal = "aal1";
    expect((await answer(all)).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
    state.aal = "aal2";
    expect((await answer(all)).message).toBe(say.sort.saved);
  });
  it("sends every answer at once, and nothing until all are chosen", async () => {
    state.permissions = new Set(["finance.cash"]);
    for (const bad of [{}, { ...all, [`is_${B}`]: "" }, { ...all, [`is_${B}`]: "maybe" }])
      expect((await answer(bad)).message).toBe(say.sort.choose);
    expect(state.rpc).not.toHaveBeenCalled();
    await answer({ ...all, [`is_${B}`]: "closed" });
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("fin_link_sort_accounts", {
      p_org: "org-1",
      p_company: ID,
      p_answers: [
        { account: A, is: "there", there: X },
        { account: B, is: "closed", there: null },
      ],
    });
  });
  it("shows the database's own words", async () => {
    state.permissions = new Set(["finance.cash"]);
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Look again." } });
    expect((await answer(all)).message).toBe("Look again.");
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
    can_send: false,
    send_from: null,
    send_problem: null,
    has_sent: false,
    sent_read_at: null,
    sent_problem: null,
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
  it("signing in for sending has its own words, and doesn't turn one into both", () => {
    expect(moneyNotices(link({ sign_in_for: ["bills", "send"] }))).toEqual(["signInBills"]);
    expect(moneyNotices(link({ sign_in_for: ["send"] }))).toEqual([]);
  });
  it("sending: signing in first, then what fails; being busy passes by itself", () => {
    const on = { can_send: true, send_from: "2027-01-01" };
    expect(sendNotices(link(on))).toEqual([]);
    expect(sendNotices(link({ ...on, sign_in_for: ["send"], send_problem: "failed" }))).toEqual([
      "signIn",
    ]);
    expect(sendNotices(link({ ...on, send_problem: "busy" }))).toEqual([]);
    expect(sendNotices(link({ ...on, send_problem: "permission" }))).toEqual(["permission"]);
    expect(sendNotices(link({ ...on, send_problem: "failed" }))).toEqual(["failing"]);
    expect(sendNotices(link({ send_problem: "failed" }))).toEqual([]);
    expect(sendNotices(link({ has_sent: true, sent_problem: "permission" }))).toEqual(["unread"]);
    for (const key of ["signIn", "permission", "failing", "unread"])
      expect(messages.finance.links.send.notice).toHaveProperty(key);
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
