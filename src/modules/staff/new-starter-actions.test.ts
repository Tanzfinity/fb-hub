import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTranslator } from "next-intl";
import messages from "@/messages/en-GB.json";

/** The real action with the workspace and the Supabase client faked. The database has its own test (new_starter_keeping_test.sql). */
const state = vi.hoisted(() => ({ permissions: new Set<string>(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      user: { aal: "aal2" },
      permissions: state.permissions,
      enabledModules: new Set(["staff"]),
    }),
    can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
    requirePermission: (ws: { permissions: Set<string> }, p: string) => {
      if (!ws.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: state.rpc }) }));

const { setNewStarterKeepMonths } = await import("./new-starter-actions");
const save = (values: Record<string, string>) => {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return setNewStarterKeepMonths({} as never, fd);
};

describe("setNewStarterKeepMonths", () => {
  beforeEach(() => {
    state.permissions = new Set(["org.manage"]);
    state.rpc.mockReset().mockResolvedValue({ error: null });
  });
  it("saves a longer time at once", async () => {
    await save({ months: "24", now: "12" });
    expect(state.rpc).toHaveBeenCalledWith("ns_set_keep_months", {
      p_org: "org-1",
      p_months: 24,
      p_seen: 12,
    });
  });
  it("asks first before a shorter time, which deletes", async () => {
    expect(JSON.stringify(await save({ months: "3", now: "12" }))).toContain(
      messages.staff.newStarters.keep.notUnderstood,
    );
    expect(state.rpc).not.toHaveBeenCalled();
    await save({ months: "3", now: "12", understood: "on" });
    expect(state.rpc).toHaveBeenCalledOnce();
  });
  it("refuses other numbers, and people who may not manage the business", async () => {
    await save({ months: "2", now: "12", understood: "on" });
    await save({ months: "73", now: "12" });
    state.permissions = new Set(["staff.new_starters"]);
    await save({ months: "24", now: "12" });
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
