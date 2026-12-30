import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  shared: false as boolean | null,
  signOut: vi.fn(),
  removed: [] as unknown[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ delete: (c: unknown) => auth.removed.push(c) }),
}));
vi.mock("@/lib/env", () => ({ publicEnv: {} }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async () => ({ data: auth.shared, error: auth.shared === null ? {} : null }),
    auth: { signOut: auth.signOut },
  }),
}));
import { signOut } from "./actions";

describe("signing out", () => {
  beforeEach(() => {
    auth.signOut.mockClear();
    auth.removed.length = 0;
  });

  it("ends every session of a person", async () => {
    auth.shared = false;
    await signOut();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "global" });
  });

  it("leaves the others in a demo signed in: they share one sign-in", async () => {
    auth.shared = true;
    await signOut();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("ends every session when the database doesn't say", async () => {
    auth.shared = null;
    await signOut();
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "global" });
  });

  it("forgets the link of a demo, which would open it again on this device", async () => {
    await signOut();
    expect(auth.removed).toContainEqual({ name: "fbhub-demo-link", path: "/demo" });
  });
});
