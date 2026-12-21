import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/**
 * Action-level tests: the real runAction and actions, with the workspace, translations and the
 * Supabase client faked. They prove the server-side gates and messages, not the database.
 */
const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  modules: new Set<string>(["incidents"]),
  rpc: vi.fn(),
  from: vi.fn(),
  sign: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("redirect"), { digest: `NEXT_REDIRECT;${url}` });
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
  createClient: async () => ({
    rpc: state.rpc,
    from: state.from,
    storage: { from: () => ({ createSignedUrl: state.sign }) },
  }),
}));

const { saveGuestRecovery, updateIssue } = await import("./actions");

const ISSUE = "11111111-1111-4111-8111-111111111111";
const m = messages.incidents;
const common = messages.actions;

function form(values: Record<string, string | string[]>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) {
    for (const one of Array.isArray(v) ? v : [v]) fd.append(k, one);
  }
  return fd;
}

const recovery = {
  issueId: ISSUE,
  area: "restaurant",
  cause: "wait_time",
  recovery: ["apology", "free_item"],
  cost: "4.50",
  outcome: "happy",
};

beforeEach(() => {
  state.permissions = new Set();
  state.modules = new Set(["incidents"]);
  state.rpc.mockReset();
  state.from.mockReset();
  state.sign.mockReset();
});

describe("saveGuestRecovery", () => {
  it("is refused without incidents.manage, before saving anything", async () => {
    state.permissions = new Set(["incidents.report"]);
    const result = await saveGuestRecovery({}, form(recovery));
    expect(result).toMatchObject({ status: "error", message: common.forbidden });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("saves the recovery in pence with every recovery ticked", async () => {
    state.permissions = new Set(["incidents.manage"]);
    state.rpc.mockResolvedValue({ data: null, error: null });
    const result = await saveGuestRecovery({}, form(recovery));
    expect(result).toMatchObject({ status: "success", message: m.guest.saved });
    expect(state.rpc).toHaveBeenCalledWith("guest_recovery_save", {
      p_incident: ISSUE,
      p_area: "restaurant",
      p_cause: "wait_time",
      p_recovery: ["apology", "free_item"],
      p_cost_pence: 450,
      p_outcome: "happy",
    });
  });

  it("refuses a cost over £5,000 with the cost message", async () => {
    state.permissions = new Set(["incidents.manage"]);
    const result = await saveGuestRecovery({}, form({ ...recovery, cost: "6000" }));
    expect(result).toMatchObject({ status: "error", message: m.guest.costInvalid });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("explains when the issue does not take a recovery", async () => {
    state.permissions = new Set(["incidents.manage"]);
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "x" } });
    const result = await saveGuestRecovery({}, form(recovery));
    expect(result).toMatchObject({ status: "error", message: m.guest.notGuest });
  });
});

describe("updateIssue", () => {
  it("asks for the recovery when a guest complaint is resolved without one", async () => {
    state.permissions = new Set(["incidents.manage"]);
    const q = {
      update: () => q,
      eq: () => q,
      select: async () => ({
        data: null,
        error: { code: "23514", message: "guest_recovery_required" },
      }),
    };
    state.from.mockReturnValue(q);
    const result = await updateIssue(
      {},
      form({ issueId: ISSUE, status: "resolved", severity: "medium" }),
    );
    expect(result).toMatchObject({ status: "error", message: m.guest.needsRecovery });
  });
});
