import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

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

const actions = await import("./held-actions");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const say = messages.actions;
const e = messages.finance.errors;

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
const VALUES = { locationId: ID, on: "2026-11-30", tips: "330", was_tips: "" };
const run = (values: Record<string, string>) => actions.saveHeld({}, form(values));

beforeEach(() => {
  state.permissions = new Set(["finance.view", "finance.bills"]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset();
  state.rpc.mockResolvedValue({ data: null, error: null });
});

describe("saveHeld", () => {
  it("needs the module, finance.bills and two-step sign-in before the database sees it", async () => {
    state.modules = new Set();
    expect(await run(VALUES)).toMatchObject({ status: "error", message: say.moduleOff });
    state.modules = new Set(["finance"]);
    state.permissions = new Set(["finance.view", "finance.manage"]);
    expect((await run(VALUES)).status).toBe("error");
    state.permissions = new Set(["finance.view", "finance.bills"]);
    state.aal = "aal1";
    expect(await run(VALUES)).toMatchObject({ status: "error", message: e.twoStep });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("sends only what changed, with what the person had in front of them; £0 is an amount, an empty box takes it away", async () => {
    expect(
      await run({
        ...VALUES,
        room_deposits: "0",
        was_room_deposits: "",
        vouchers_other: "",
        was_vouchers_other: "50.00",
        other: "12",
        was_other: "12.00",
      }),
    ).toMatchObject({ status: "success", message: messages.finance.held.type.saved });
    const at = { p_org: "org-1", p_location: ID, p_on: "2026-11-30" };
    expect(state.rpc.mock.calls).toEqual([
      ["fin_save_held", { ...at, p_kind: "room_deposits", p_pence: 0, p_was_pence: null }],
      ["fin_save_held", { ...at, p_kind: "vouchers_other", p_pence: null, p_was_pence: 5_000 }],
      ["fin_save_held", { ...at, p_kind: "tips", p_pence: 33_000, p_was_pence: null }],
    ]);
  });

  it("refuses words and amounts below £0, and says so when nothing changed", async () => {
    for (const tips of ["lots", "-5"])
      expect(await run({ ...VALUES, tips })).toMatchObject({
        status: "error",
        message: e.heldAmount,
      });
    expect(state.rpc).not.toHaveBeenCalled();
    expect(await run({ ...VALUES, tips: "", was_tips: "" })).toMatchObject({
      message: messages.finance.sales.nothingChanged,
    });
  });

  it("passes on the words of the database, and names what was saved before", async () => {
    state.rpc.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({
      data: null,
      error: { code: "22023", message: "Someone changed this amount.", details: null },
    });
    const result = await run({ ...VALUES, other: "5" });
    expect(result.status).toBe("error");
    expect(result.message).toContain("Tips not paid out yet on 30/11/2026");
    expect(result.message).toContain("Someone changed this amount.");
  });
});
