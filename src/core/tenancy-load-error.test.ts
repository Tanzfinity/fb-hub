import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: (f: unknown) => f,
}));
vi.mock("next/navigation", () => ({
  notFound: () => notFound(),
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));
vi.mock("./auth", () => ({
  getSessionClaims: async () => ({ id: "u1", email: "a@example.test" }),
}));

import { getWorkspace } from "./tenancy";

describe("getWorkspace when the database cannot answer", () => {
  beforeEach(() => {
    rpc.mockReset();
    notFound.mockClear();
  });

  it("throws a load error instead of showing Page not found", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "57014", message: "statement timeout" },
    });
    await expect(getWorkspace("oakmere")).rejects.toThrow(/could not be loaded/);
    expect(notFound).not.toHaveBeenCalled();
  });

  it("still shows Page not found when the business is unknown or the person is not a member", async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    await expect(getWorkspace("nobody")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });
});
