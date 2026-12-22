import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: "u1" } } }) },
  }),
}));

const { updateSession } = await import("./proxy");

describe("updateSession", () => {
  it("passes the address asked for to the page, replacing any value the browser sent", async () => {
    const res = await updateSession(
      new NextRequest("https://hub.test/app/x/tasks/7?tab=notes", {
        headers: { "x-requested-path": "//evil.com" },
      }),
    );
    expect(res.headers.get("x-middleware-request-x-requested-path")).toBe(
      "/app/x/tasks/7?tab=notes",
    );
  });
});
