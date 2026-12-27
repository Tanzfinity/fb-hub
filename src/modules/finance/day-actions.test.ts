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

const actions = await import("./day-actions");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const at = { location: ID, day: "2026-11-13", version: "4" };
const e = messages.finance.errors;

/** Each action with the one permission that it needs and the function that it calls. */
const table = [
  ["saveDay", "finance.bills", "fin_save_day", { ...at, what: "sales", net_rooms: "4,600" }],
  ["handInDay", "finance.bills", "fin_hand_in_day", at],
  ["closeDay", "finance.close_day", "fin_close_day", { ...at, seen: "abc" }],
  ["sendBackDay", "finance.close_day", "fin_send_back_day", { ...at, reason: "Look at rooms" }],
  ["reopenClosedDay", "finance.manage", "fin_reopen_day", { ...at, reason: "A late invoice" }],
  [
    "saveBanking",
    "finance.bills",
    "fin_save_banking",
    { location: ID, on: "2026-11-14", amount: "1,815", reference: "Slip 12" },
  ],
  ["undoBanking", "finance.bills", "fin_save_banking", { location: ID, id: ID }],
  [
    "billPaidOut",
    "finance.bills",
    "fin_bill_paid_out",
    { id: ID, pence: "4500", supplier: "Corner shop", line: "cleaning", area: "shared", vat: "" },
  ],
] as const;

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};

describe("the actions of a day", () => {
  beforeEach(() => {
    state.permissions = new Set(["finance.view", "finance.bills", "finance.close_day"]);
    state.permissions.add("finance.manage");
    state.modules = new Set(["finance"]);
    state.aal = "aal2";
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it.each(table)("%s needs %s, two steps and the module", async (name, permission, fn, values) => {
    const run = () => actions[name]({}, form(values));
    state.permissions.delete(permission);
    expect((await run()).status).toBe("error");
    state.permissions.add(permission);
    state.aal = "aal1";
    expect((await run()).status).toBe("error");
    state.aal = "aal2";
    state.modules = new Set();
    expect((await run()).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
    state.modules = new Set(["finance"]);
    expect((await run()).status).toBe("success");
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith(
      fn,
      expect.objectContaining({ p_org: "org-1" }),
    );
  });

  it("signs exactly what the page showed", async () => {
    await actions.closeDay({}, form({ ...at, seen: "abc" }));
    expect(state.rpc).toHaveBeenCalledWith("fin_close_day", {
      p_org: "org-1",
      p_location: ID,
      p_day: "2026-11-13",
      p_version: 4,
      p_seen: "abc",
    });
  });

  it("sends what was banked in pence, and nothing to take it away", async () => {
    await actions.saveBanking({}, form(table[5][3]));
    await actions.undoBanking({}, form(table[6][3]));
    expect(state.rpc.mock.calls.map((c) => [c[1].p_id, c[1].p_banked_on, c[1].p_pence])).toEqual([
      [null, "2026-11-14", 181_500],
      [ID, null, null],
    ]);
  });

  it("says what is wrong before the database is asked", async () => {
    const reason = await actions.sendBackDay({}, form({ ...at, reason: " " }));
    expect(JSON.stringify(reason)).toContain(e.dayReason);
    const none = await actions.saveBanking({}, form({ ...table[5][3], amount: "0" }));
    expect(JSON.stringify(none)).toContain(e.banked);
    const words = await actions.saveDay({}, form({ ...at, what: "sales", net_rooms: "a lot" }));
    expect(JSON.stringify(words)).toContain(e.dayAmount);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("passes on the words of the database", async () => {
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "The sales changed since you looked. Look again." },
    });
    const r = await actions.closeDay({}, form({ ...at, seen: "abc" }));
    expect(r).toMatchObject({ status: "error" });
    expect(JSON.stringify(r)).toContain("The sales changed since you looked.");
  });
});
