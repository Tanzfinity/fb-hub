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

const actions = await import("./link-actions");
const ID = "7d3f1c52-8f0e-4c5f-9a1b-2f6f0c1d2e3f";
const say = messages.finance.links;

function form(values: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
const all = [
  ["startLink", { company: ID }],
  ["chooseLink", { start: ID, organisation: "x-1" }],
  ["checkLink", { link: ID }],
  ["endLink", { link: ID }],
  ["switchLinks", { on: "no" }],
] as const;
const run = (name: (typeof all)[number][0], values: Record<string, string>) =>
  actions[name]({}, form(values));
const answers = (data: unknown) => state.invoke.mockResolvedValue({ data, error: null });

beforeEach(() => {
  state.permissions = new Set(["finance.manage", "integrations.manage"]);
  state.modules = new Set(["finance"]);
  state.aal = "aal2";
  state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  state.invoke.mockReset().mockResolvedValue({ data: null, error: new Error("down") });
});

describe("who may", () => {
  it.each(all)(
    "%s needs both permissions, two-step sign-in and its fields",
    async (name, values) => {
      for (const p of ["finance.manage", "integrations.manage"]) {
        state.permissions = new Set([p]);
        expect((await run(name, values)).message).toBe(messages.actions.forbidden);
      }
      state.permissions = new Set(["finance.manage", "integrations.manage"]);
      state.aal = "aal1";
      expect((await run(name, values)).message).toBe(messages.finance.errors.twoStep);
      state.aal = "aal2";
      expect((await run(name, {})).status).toBe("error");
      expect(state.rpc).not.toHaveBeenCalled();
      expect(state.invoke).not.toHaveBeenCalled();
    },
  );
  it("with Finance switched off only disconnecting works", async () => {
    state.modules = new Set();
    answers({ told: true });
    for (const [name, values] of all)
      expect((await run(name, values)).status).toBe(name === "endLink" ? "success" : "error");
    expect(state.rpc.mock.calls.map(([n]) => n)).toEqual(["fin_link_end"]);
  });
});

describe("connecting", () => {
  it("gives the address of a sign-in page that we know, and no other", async () => {
    for (const url of [
      "https://login.xero.com/identity/connect/authorize?state=1",
      "/app/acme/finance/setup/accounts/practice?state=1",
    ]) {
      answers({ url });
      expect(await run("startLink", { company: ID })).toMatchObject({
        status: "success",
        data: { url },
      });
    }
    for (const url of [
      "https://login.xero.com.evil.example/identity/connect/authorize?",
      "https://evil.example",
      "//evil.example",
      "javascript:alert(1)",
      "/app/other/finance/setup/accounts/practice?state=1",
      undefined,
    ]) {
      answers({ url });
      expect(await run("startLink", { company: ID })).toMatchObject({
        status: "error",
        message: say.problem.failed,
      });
    }
  });
  it("says the database's own reason, and ours", async () => {
    answers({ error: "refused", message: "Connecting to Xero is not available yet." });
    expect((await run("startLink", { company: ID })).message).toBe(
      "Connecting to Xero is not available yet.",
    );
    answers({ error: "not_set_up" });
    expect((await run("startLink", { company: ID })).message).toBe(say.problem.not_set_up);
  });
  it("chooses one of what was found", async () => {
    expect(await run("chooseLink", { start: ID, organisation: "x-1" })).toMatchObject({
      status: "success",
      message: say.connectedNow,
    });
    expect(state.rpc).toHaveBeenCalledWith("fin_link_choose", {
      p_org: "org-1",
      p_start: ID,
      p_external_id: "x-1",
    });
    expect((await run("chooseLink", { start: ID })).message).toBe(
      messages.finance.errors.chooseOrganisation,
    );
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "In euros." } });
    expect((await run("chooseLink", { start: ID, organisation: "x-1" })).message).toBe("In euros.");
  });
});

describe("checking", () => {
  it.each([
    [{ left: 1 }, "success", "The connection works. You can check 1 more time today."],
    [{ left: 0 }, "success", "The connection works. That was the last check for today."],
    [{ left: 3, error: "sign_in_again" }, "success", say.checkedLost],
    [{ left: 3, error: "off" }, "error", say.checkOff],
    [{ error: "refused", message: "Checked 20 times today." }, "error", "Checked 20 times today."],
  ])("%o", async (answer, status, message) => {
    answers(answer);
    expect(await run("checkLink", { link: ID })).toMatchObject({ status, message });
  });
});

describe("disconnecting", () => {
  it("tells Xero first, then ends it", async () => {
    const order: string[] = [];
    state.invoke.mockImplementation(
      async () => (order.push("tell"), { data: { told: true }, error: null }),
    );
    state.rpc.mockImplementation(async () => (order.push("end"), { data: null, error: null }));
    expect((await run("endLink", { link: ID })).message).toBe(say.ended);
    expect(order).toEqual(["tell", "end"]);
  });
  it("ends it all the same when Xero can't be told, and says what to do there", async () => {
    for (const reply of [
      { data: { told: false }, error: null },
      { data: null, error: new Error("x") },
    ]) {
      state.invoke.mockResolvedValue(reply);
      expect(await run("endLink", { link: ID })).toMatchObject({
        status: "success",
        message: say.endedHereOnly,
      });
    }
    expect(state.rpc).toHaveBeenCalledTimes(2);
  });
  it("is not said to be done when it isn't", async () => {
    answers({ told: true });
    state.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "secret" } });
    const result = await run("endLink", { link: ID });
    expect(result.status).toBe("error");
    expect(result.message).not.toContain("secret");
  });
});
