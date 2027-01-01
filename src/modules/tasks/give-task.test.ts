import { beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => ({ update: null as unknown, rule: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/core/server-action", async (orig) => ({
  ...(await orig<object>()),
  runAction: async (_: unknown, rule: unknown, act: (c: unknown) => Promise<unknown>) => {
    sent.rule = rule;
    const q = {
      update: (v: unknown) => ((sent.update = v), q),
      eq: () => q,
      select: async () => ({ data: [{ id: "x" }], error: null }),
    };
    return act({
      ws: { organisation: { id: "o" } },
      supabase: { from: () => q },
      t: (k: string) => k,
    });
  },
}));

import { giveTask } from "./actions";

const ID = "11111111-1111-4111-8111-111111111111";
const give = (assignee: string) => {
  const fd = new FormData();
  fd.set("taskId", ID);
  fd.set("assignee", assignee);
  return giveTask({}, fd);
};
beforeEach(() => void (sent.update = null));

describe("giving a task to somebody else", () => {
  it("is for people who may manage tasks", async () => {
    await give("");
    expect(sent.rule).toMatchObject({ module: "tasks", permissions: ["tasks.manage"] });
  });
  it.each([
    [`user:${ID}`, { assignee_id: ID, assigned_role_id: null }],
    [`role:${ID}`, { assignee_id: null, assigned_role_id: ID }],
    ["", { assignee_id: null, assigned_role_id: null }],
  ])("sends %s as one person, one role or nobody", async (to, update) => {
    expect(await give(to)).toEqual({ message: "given" });
    expect(sent.update).toEqual(update);
  });
  it.each(["user:me", `team:${ID}`, "x"])("refuses %s", async (to) => {
    await give(to).catch(() => null);
    expect(sent.update).toBeNull();
  });
});
