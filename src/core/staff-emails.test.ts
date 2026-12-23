import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "./tenancy";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("./tenancy", () => ({
  can: (ws: { permissions: Set<string> }, p: string) => ws.permissions.has(p),
}));

import { staffEmails } from "./staff-emails";

const ws = (...permissions: string[]) =>
  ({
    user: { email: "me@example.test" },
    organisation: { id: "org" },
    membershipId: "me",
    permissions: new Set(permissions),
  }) as unknown as Workspace;

beforeEach(() => {
  db.rpc.mockReset().mockResolvedValue({
    data: [{ membership_id: "a", email: "a@example.test" }],
    error: null,
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("staffEmails", () => {
  it("gives ordinary staff their own address without asking the database", async () => {
    expect([...(await staffEmails(ws("rota.view", "staff.view"), ["me", "a"]))]).toEqual([
      ["me", "me@example.test"],
    ]);
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it.each(["tasks.manage", "staff.manage", "rota.manage"])(
    "asks for colleagues with %s",
    async (p) => {
      const emails = await staffEmails(ws(p), ["me", "a", "b"]);
      expect([...emails.keys()]).toEqual(["me", "a"]);
      expect(db.rpc).toHaveBeenCalledWith("staff_emails", {
        p_org: "org",
        p_memberships: ["a", "b"],
      });
    },
  );

  it("leaves addresses out when the read fails", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
    expect((await staffEmails(ws("staff.manage"), ["a"])).size).toBe(0);
  });
});
