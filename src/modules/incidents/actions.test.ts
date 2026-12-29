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

const { updateIssue } = await import("./actions");
const { recoveryKey } = await import("./guest/schema");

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

/** The incident_reports update, recorded; `answer` is what the database says. */
function updates(answer: unknown = { data: [{ id: ISSUE }], error: null }) {
  const patches: Record<string, unknown>[] = [];
  const q = {
    update: (p: Record<string, unknown>) => {
      patches.push(p);
      return q;
    },
    eq: () => q,
    select: async () => answer,
  };
  state.from.mockReturnValue(q);
  return patches;
}
const open = { issueId: ISSUE, status: "open", severity: "medium", assignedTo: "" };
const issueWas = JSON.stringify({
  status: "open",
  severity: "medium",
  assignedTo: "",
  resolutionNotes: "",
});
const blank = { area: "", cause: "", cost: "", outcome: "unknown" };
const recoveryWas = recoveryKey({ ...blank, recovery: [] });
const page = { ...open, ...blank, issueWas, recoveryWas };
const rpcSaved = {
  p_incident: ISSUE,
  p_area: "restaurant",
  p_cause: "wait_time",
  p_recovery: ["apology", "free_item"],
  p_cost_pence: 450,
  p_outcome: "happy",
};

describe("updateIssue: one save for a guest complaint", () => {
  beforeEach(() => {
    state.permissions = new Set(["incidents.manage"]);
    state.rpc.mockResolvedValue({ data: null, error: null });
  });

  it("records how it was put right, then resolves it", async () => {
    const order: string[] = [];
    state.rpc.mockImplementation(async () => {
      order.push("recovery");
      return { data: null, error: null };
    });
    const patches = updates();
    const from = state.from.getMockImplementation()!;
    state.from.mockImplementation((...a: unknown[]) => {
      order.push("issue");
      return from(...a);
    });
    const result = await updateIssue(
      {},
      form({ ...page, ...recovery, status: "resolved", resolutionNotes: "Meal replaced" }),
    );
    expect(result).toMatchObject({ status: "success", message: m.resolvedNotice });
    expect(state.rpc).toHaveBeenCalledWith("guest_recovery_save", rpcSaved);
    expect(patches).toEqual([{ status: "resolved", resolution_notes: "Meal replaced" }]);
    expect(order).toEqual(["recovery", "issue"]);
  });

  it("asks for the recovery when a guest complaint is resolved without one", async () => {
    updates({ data: null, error: { code: "23514", message: "guest_recovery_required" } });
    const result = await updateIssue({}, form({ ...page, status: "resolved" }));
    expect(result).toMatchObject({ status: "error", message: m.guest.needsRecovery });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("tells a person who is not a manager that a manager must record it", async () => {
    state.permissions = new Set(["incidents.report"]);
    updates({ data: null, error: { code: "23514", message: "guest_recovery_required" } });
    const result = await updateIssue({}, form({ ...open, issueWas, status: "resolved" }));
    expect(result).toMatchObject({ status: "error", message: m.guest.needsManager });
  });

  it("a half-filled recovery saves nothing and says what is missing", async () => {
    const patches = updates();
    const result = await updateIssue(
      {},
      form({ ...page, area: "restaurant", status: "in_progress" }),
    );
    expect(result).toMatchObject({ status: "error", message: m.guest.unfinished });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(patches).toEqual([]);
  });

  it("changing the owner needs no recovery, and leaves the rest as a colleague may have it", async () => {
    const patches = updates();
    const owner = "22222222-2222-4222-8222-222222222222";
    const result = await updateIssue({}, form({ ...page, assignedTo: owner }));
    expect(result).toMatchObject({ status: "success", message: m.updated });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(patches).toEqual([{ assigned_to: owner }]);
  });

  it("notes sent back with the browser's line ends are not a change", async () => {
    const patches = updates();
    const was = JSON.parse(issueWas);
    await updateIssue(
      {},
      form({
        ...page,
        issueWas: JSON.stringify({ ...was, resolutionNotes: "One\nTwo" }),
        resolutionNotes: "One\r\nTwo",
        status: "in_progress",
      }),
    );
    expect(patches).toEqual([{ status: "in_progress" }]);
  });

  it("saving only the recovery does not touch the issue", async () => {
    const patches = updates();
    const result = await updateIssue({}, form({ ...page, ...recovery }));
    expect(result).toMatchObject({ status: "success", message: m.guest.saved });
    expect(state.rpc).toHaveBeenCalledWith("guest_recovery_save", rpcSaved);
    expect(patches).toEqual([]);
  });

  it("a recovery that is as it was is not recorded again", async () => {
    updates();
    await updateIssue(
      {},
      form({ ...page, ...recovery, recoveryWas: recoveryKey(recovery), status: "in_progress" }),
    );
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is refused without incidents.manage, before saving anything", async () => {
    state.permissions = new Set(["incidents.report"]);
    const patches = updates();
    const result = await updateIssue({}, form({ ...page, ...recovery }));
    expect(result).toMatchObject({ status: "error", message: common.forbidden });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(patches).toEqual([]);
  });

  it("refuses a cost over £5,000 with the cost message", async () => {
    const patches = updates();
    const result = await updateIssue({}, form({ ...page, ...recovery, cost: "6000" }));
    expect(result).toMatchObject({ status: "error", message: m.guest.costInvalid });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(patches).toEqual([]);
  });

  it("explains when the issue does not take a recovery", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "x" } });
    const patches = updates();
    const result = await updateIssue({}, form({ ...page, ...recovery, status: "resolved" }));
    expect(result).toMatchObject({ status: "error", message: m.guest.notGuest });
    expect(patches).toEqual([]);
  });
});

describe("updateIssue: other issues", () => {
  it("saves every field when the page does not say what it showed", async () => {
    state.permissions = new Set(["incidents.manage"]);
    const patches = updates();
    const result = await updateIssue({}, form({ ...open, status: "resolved" }));
    expect(result).toMatchObject({ status: "success", message: m.resolvedNotice });
    expect(patches).toEqual([
      { status: "resolved", resolution_notes: null, severity: "medium", assigned_to: null },
    ]);
  });
});
