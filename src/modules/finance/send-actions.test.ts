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
const { answerSend, closeSend, lookedAtSend, saveLinkSend, sendBills } =
  await import("./send-actions");
const { payBills } = await import("./actions");
const { PAGE_IS_OLD } = await import("./links");

const [A, B] = ["7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f", "8d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f"];
const SEEN = "2027-01-04 10:00:00+00";
const say = messages.finance.sends;
const form = (values: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orgSlug: "acme", ...values }))
    for (const one of [v].flat()) fd.append(k, one);
  return fd;
};

beforeEach(() => {
  state.permissions = new Set(["finance.bills"]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset().mockResolvedValue({ data: 1, error: null });
  state.invoke.mockReset().mockResolvedValue({ data: { sent: true }, error: null });
});

describe("who can", () => {
  const all = () => [
    sendBills({}, form({ bill: A })),
    answerSend({}, form({ bill: A, seen: SEEN, answer: "not_same:true" })),
    closeSend({}, form({ bill: A, seen: SEEN })),
    lookedAtSend({}, form({ bill: A, kind: "differs", stamp: "x" })),
  ];
  const refused = async () => {
    for (const r of await Promise.all(all())) expect(r.status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.invoke).not.toHaveBeenCalled();
  };
  it("nobody without the right to bills, two-step sign-in, or Finance", async () => {
    state.permissions = new Set(["finance.view", "finance.manage", "integrations.manage"]);
    await refused();
    state.permissions = new Set(["finance.bills"]);
    state.aal = "aal1";
    await refused();
    state.aal = "aal2";
    state.modules = new Set();
    await refused();
  });
  it("switching it on needs the rights to the connection", async () => {
    const fd = () => form({ link: A, seen: SEEN, send: "yes", from: "2027-01-01" });
    for (const p of [["finance.bills"], ["finance.manage"], ["integrations.manage"]]) {
      state.permissions = new Set(p);
      expect((await saveLinkSend({}, fd())).status).toBe("error");
    }
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("sending", () => {
  it("saves first, then goes at once for the same bills", async () => {
    expect((await sendBills({}, form({ bill: [A, B] }))).message).toContain("Xero has answered.");
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("fin_send_bills", {
      p_org: "org-1",
      p_bills: [A, B],
    });
    expect(state.invoke).toHaveBeenCalledExactlyOnceWith(
      "fin-accounts",
      expect.objectContaining({ body: { action: "send", org: "org-1", bills: [A, B] } }),
    );
  });
  it("is saved also when Xero can't be reached; then it says later, not sent", async () => {
    state.invoke.mockResolvedValue({ data: null, error: new Error("down") });
    const r = await sendBills({}, form({ bill: A }));
    expect(r).toMatchObject({ status: "success" });
    expect(r.message).toContain("within about 15 minutes");
  });
  it("nothing goes when the database refuses, and its words are shown", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Not yet." } });
    expect((await sendBills({}, form({ bill: A }))).message).toBe("Not yet.");
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("needs bills, and no more than one answer of Xero can be waited for", async () => {
    for (const bill of [[], ["x"], Array<string>(51).fill(A)])
      expect((await sendBills({}, form({ bill }))).message).toBe(say.tickSome);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("answers", () => {
  const answer = (a?: string) =>
    answerSend({}, form({ bill: A, seen: SEEN, ...(a === undefined ? {} : { answer: a }) }));
  it.each([
    ["same:x-1", { same: "x-1" }],
    ["not_same:true", { not_same: true }],
    ["mixed_vat:true", { mixed_vat: true }],
    ["part:p", { part: "p" }],
    ["account:200", { account: "200" }],
    ["supplier:c", { supplier: "c" }],
    ["supplier:new", { supplier: null }],
    ["no_vat:NONE", { no_vat: "NONE" }],
  ])("%s", async (given, sent) => {
    expect((await answer(given)).status).toBe("success");
    expect(state.rpc.mock.calls[0]).toEqual([
      "fin_send_answer",
      { p_org: "org-1", p_bill: A, p_seen: SEEN, p_answer: sent },
    ]);
    // one that is there already has nothing to send
    expect(state.invoke).toHaveBeenCalledTimes("same" in sent ? 0 : 1);
  });
  it("nothing or nonsense is no answer", async () => {
    for (const bad of [undefined, "", "same:", "other:1", "same"])
      expect((await answer(bad)).message).toBe(say.choose);
    expect(state.rpc).not.toHaveBeenCalled();
  });
});

describe("changed in another tab", () => {
  it("each form is told, so that it can offer the page as it is now", async () => {
    const message = "This has changed since you opened the page. Look at it again.";
    state.permissions = new Set(["finance.bills", "finance.manage", "integrations.manage"]);
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message } });
    for (const r of [
      await answerSend({}, form({ bill: A, seen: SEEN, answer: "not_same:true" })),
      await closeSend({}, form({ bill: A, seen: SEEN })),
      await lookedAtSend({}, form({ bill: A, kind: "differs", stamp: "x" })),
      await saveLinkSend({}, form({ link: A, seen: SEEN, send: "no" })),
    ])
      expect(r).toMatchObject({ status: "error", message, data: PAGE_IS_OLD });
  });
});

describe("switching it on and off", () => {
  const save = (v: Record<string, string>) => saveLinkSend({}, form({ link: A, seen: SEEN, ...v }));
  beforeEach(() => {
    state.permissions = new Set(["finance.manage", "integrations.manage"]);
  });
  it("on needs a day, off doesn't, and neither sends anything now", async () => {
    for (const from of ["", "01/01/2027"])
      expect((await save({ send: "yes", from })).message).toBe(
        messages.finance.links.send.chooseDay,
      );
    expect(state.rpc).not.toHaveBeenCalled();
    await save({ send: "yes", from: "2027-01-01" });
    await save({ send: "no" });
    expect(state.rpc.mock.calls.map(([, a]) => a.p_options)).toEqual([
      { can_send: true, send_from: "2027-01-01" },
      { can_send: false },
    ]);
    expect(state.invoke).not.toHaveBeenCalled();
  });
});

describe("B6 is it recorded in Xero as well", () => {
  const pay = (items: unknown) =>
    payBills({}, form({ paidOn: "2027-01-01", method: "bank", items: JSON.stringify(items) }));
  const item = { bill_id: A, amount_pence: 100, seen: SEEN };
  it("the answer goes with the payment, and nothing is made up when nobody was asked", async () => {
    await pay([{ ...item, in_books: true }, item]);
    expect(state.rpc.mock.calls[0][1].p_items).toEqual([{ ...item, in_books: true }, item]);
    expect((await pay([{ ...item, in_books: "yes" }])).status).toBe("error");
  });
});
