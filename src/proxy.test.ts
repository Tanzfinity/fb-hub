import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/proxy", () => ({ updateSession }));

const { NextResponse } = await import("next/server");
const { proxy } = await import("./proxy");
const { frameSites, forgetFrameSites } = await import("./lib/frame-sites");

const ask = async (path: string) => {
  const res = await proxy(new NextRequest(`https://hub.example.com${path}`));
  const csp = res.headers.get("content-security-policy") ?? "";
  return csp.split("; ").find((d) => d.startsWith("frame-ancestors"));
};
const answers = (body: unknown, ok = true) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 }));

beforeEach(() => {
  forgetFrameSites();
  updateSession.mockReset().mockImplementation(async () => NextResponse.next());
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.com";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "a-public-key-for-tests";
});

describe("who may frame a page", () => {
  it("lets only the spa's listed websites frame its booking screen", async () => {
    vi.stubGlobal("fetch", answers(["https://hotel.co.uk", "https://www.hotel.co.uk"]));
    expect(await ask("/embed/spa/oak-spa")).toBe(
      "frame-ancestors https://hotel.co.uk https://www.hotel.co.uk",
    );
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("refuses every site when there is no list, no answer or a bad answer", async () => {
    vi.stubGlobal("fetch", answers([]));
    expect(await ask("/embed/spa/unknown")).toBe("frame-ancestors 'none'");
    vi.stubGlobal("fetch", answers({ message: "down" }, false));
    expect(await ask("/embed/spa/failing")).toBe("frame-ancestors 'none'");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    expect(await ask("/embed/spa/slow")).toBe("frame-ancestors 'none'");
    vi.stubGlobal("fetch", answers(["*", "https://a.co.uk; script-src *", "http://b.co.uk"]));
    expect(await ask("/embed/spa/odd")).toBe("frame-ancestors 'none'");
  });

  it("never frames any other page", async () => {
    const fetch = answers(["https://hotel.co.uk"]);
    vi.stubGlobal("fetch", fetch);
    for (const path of [
      "/",
      "/app/oak",
      "/book/oak-spa",
      "/embed/spa/a/b",
      "/embed/spa/Not%20ok",
    ]) {
      expect(await ask(path), path).toBe("frame-ancestors 'none'");
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks once a minute for each spa, and asks again after a failure", async () => {
    const good = answers(["https://hotel.co.uk"]);
    vi.stubGlobal("fetch", good);
    await frameSites("oak-spa", 0);
    await frameSites("oak-spa", 59_000);
    expect(good).toHaveBeenCalledTimes(1);
    await frameSites("oak-spa", 61_000);
    expect(good).toHaveBeenCalledTimes(2);
    const bad = answers({}, false);
    vi.stubGlobal("fetch", bad);
    await frameSites("ash-spa", 0);
    await frameSites("ash-spa", 1);
    expect(bad).toHaveBeenCalledTimes(2);
  });
});
