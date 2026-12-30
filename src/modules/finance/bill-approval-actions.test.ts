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

const { decideBill } = await import("./bill-approval-actions");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const e = messages.finance.errors;
const run = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ orgSlug: "acme", bill: ID, seen: "s1", ...values }))
    fd.set(k, v);
  return decideBill({}, fd);
};

describe("decideBill", () => {
  beforeEach(() => {
    state.permissions = new Set(["finance.approve_bills", "finance.bills"]);
    state.modules = new Set(["finance"]);
    state.aal = "aal2";
    state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  });

  it("sends the version that the person saw", async () => {
    expect((await run({ decision: "approve" })).status).toBe("success");
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith("fin_decide_bill", {
      p_org: "org-1",
      p_bill: ID,
      p_seen: "s1",
      p_decision: "approve",
      p_note: null,
    });
  });

  it("needs the right permission for each decision, two steps and the module", async () => {
    state.permissions = new Set(["finance.bills"]);
    for (const decision of ["approve", "send_back"])
      expect((await run({ decision, note: "Which fridge?" })).status).toBe("error");
    state.permissions = new Set(["finance.approve_bills"]);
    expect((await run({ decision: "send" })).status).toBe("error");
    state.aal = "aal1";
    expect((await run({ decision: "approve" })).message).toBe(e.twoStep);
    state.aal = "aal2";
    state.modules = new Set();
    expect((await run({ decision: "approve" })).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("asks for the question, and shows the database's own words", async () => {
    expect((await run({ decision: "send_back", note: " " })).message).toBe(e.billQuestion);
    expect((await run({ decision: "send_back", note: "x" })).message).toBe(e.billNote);
    expect((await run({ decision: "pay" })).status).toBe("error");
    expect(state.rpc).not.toHaveBeenCalled();
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Over it." } });
    expect((await run({ decision: "approve" })).message).toBe("Over it.");
  });
});
