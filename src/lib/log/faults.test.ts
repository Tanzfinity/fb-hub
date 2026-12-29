import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ForbiddenError } from "@/core/permissions";
import { faultOf, forgetFaults, reportFault, toSend } from "./faults";

const page = { kind: "page" as const, route: "/app/[orgSlug]/rota", digest: "42" };
const fetched = vi.fn();
beforeEach(() => {
  forgetFaults();
  fetched.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetched);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public");
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef1234567");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("faults", () => {
  it("sends the pattern, digest, release and count, and nothing a person typed", async () => {
    await reportFault("request.failed", {
      kind: "page",
      route: "/app/[orgSlug]/staff/[membershipId]",
      userId: "u-1",
      organisationId: "o-1",
      orgSlug: "grand-hotel",
      error: Object.assign(new Error("Priya's NI number QQ123456C is wrong"), { digest: "987" }),
    });
    const [url, init] = fetched.mock.calls[0];
    expect(url).toBe("https://db.example/rest/v1/rpc/record_app_fault");
    expect(JSON.parse(init.body)).toEqual({
      p_kind: "page",
      p_route: "/app/[orgSlug]/staff/[membershipId]",
      p_digest: "987",
      p_release: "abcdef1",
      p_count: 1,
    });
  });

  it("names a failed action by its area and the database's code", () => {
    expect(
      faultOf("action.failed", { action: "rota", module: "rota", error: { code: "57014" } }),
    ).toEqual({ kind: "action", route: "action.failed rota", digest: "57014" });
    expect(faultOf("part.failed", { action: "approvals", error: new TypeError("x") })).toEqual({
      kind: "part",
      route: "part.failed approvals",
      digest: "TypeError",
    });
  });

  it("leaves out redirects, refusals and visitors who left", () => {
    expect(faultOf("x", { error: new ForbiddenError("rota.manage") })).toBeNull();
    expect(faultOf("x", { error: { digest: "NEXT_REDIRECT;/x" } })).toBeNull();
    expect(faultOf("x", { error: new DOMException("gone", "AbortError") })).toBeNull();
  });

  it("holds repeats for a minute and sends their number with the next", () => {
    expect(toSend(page, 0)).toBe(1);
    expect(toSend(page, 1000)).toBe(0);
    expect(toSend(page, 2000)).toBe(0);
    expect(toSend(page, 60_000)).toBe(3);
  });

  it("sends at most twenty a minute whatever breaks", () => {
    const sent = Array.from({ length: 500 }, (_, i) => toSend({ ...page, digest: `${i}` }, 0));
    expect(sent.reduce((a, b) => a + b, 0)).toBe(20);
    expect(toSend({ ...page, digest: "next" }, 60_000)).toBe(1);
  });

  it("never throws, and is silent outside production", async () => {
    fetched.mockRejectedValue(new Error("down"));
    await expect(reportFault("x", page)).resolves.toBeUndefined();
    forgetFaults();
    fetched.mockClear();
    vi.stubEnv("NODE_ENV", "test");
    await reportFault("x", page);
    expect(fetched).not.toHaveBeenCalled();
  });
});
