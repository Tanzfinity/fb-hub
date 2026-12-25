import { readdirSync } from "node:fs";
import { join } from "node:path";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/proxy", () => ({ updateSession }));

const { default: nextConfig } = await import("../next.config");
const { NextResponse } = await import("next/server");
const { proxy, config } = await import("./proxy");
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

describe("the older framing header", () => {
  // It cannot hold a list, so the two website forms must go without it: a browser that still
  // obeys it would show an empty box on a listed website.
  it("is sent with every page but the website forms", async () => {
    const rules = await nextConfig.headers!();
    const denied = (path: string) =>
      rules.some(
        (r) =>
          r.headers.some((h) => h.key === "X-Frame-Options" && h.value === "DENY") &&
          new RegExp(`^${r.source}$`).test(path),
      );
    expect(denied("/embed/spa/oak")).toBe(false);
    expect(denied("/embed/events/oak")).toBe(false);
    for (const path of ["/", "/enquire/oak", "/book/oak", "/app/oak/events", "/embed/other/oak"]) {
      expect(denied(path), path).toBe(true);
    }
  });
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
      "/embed/other/oak-spa",
      "/enquire/oak-events",
      "/embed/spa/Not%20ok",
    ]) {
      expect(await ask(path), path).toBe("frame-ancestors 'none'");
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps each form's websites apart, even when two forms share a page name", async () => {
    const fetch = vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify([
            url.endsWith("/ev_public_frame") ? "https://events.co.uk" : "https://spa.co.uk",
          ]),
        ),
    );
    vi.stubGlobal("fetch", fetch);
    expect(await ask("/embed/events/oak")).toBe("frame-ancestors https://events.co.uk");
    expect(await ask("/embed/spa/oak")).toBe("frame-ancestors https://spa.co.uk");
    expect(await ask("/embed/events/oak")).toBe("frame-ancestors https://events.co.uk");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("asks once a minute for each spa, and asks again after a failure", async () => {
    const good = answers(["https://hotel.co.uk"]);
    vi.stubGlobal("fetch", good);
    await frameSites("spa", "oak-spa", 0);
    await frameSites("spa", "oak-spa", 59_000);
    expect(good).toHaveBeenCalledTimes(1);
    await frameSites("spa", "oak-spa", 61_000);
    expect(good).toHaveBeenCalledTimes(2);
    const bad = answers({}, false);
    vi.stubGlobal("fetch", bad);
    await frameSites("spa", "ash-spa", 0);
    await frameSites("spa", "ash-spa", 1000);
    expect(bad).toHaveBeenCalledTimes(1);
    await frameSites("spa", "ash-spa", 6000);
    expect(bad).toHaveBeenCalledTimes(2);
  });

  it("uses the last good list for ten minutes when the database does not answer", async () => {
    vi.stubGlobal("fetch", answers(["https://hotel.co.uk"]));
    await frameSites("spa", "oak-spa", 0);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));
    expect(await frameSites("spa", "oak-spa", 70_000)).toEqual(["https://hotel.co.uk"]);
    expect(await frameSites("spa", "oak-spa", 590_000)).toEqual(["https://hotel.co.uk"]);
    expect(await frameSites("spa", "oak-spa", 700_000)).toEqual([]);
  });

  it("runs on every page under /embed/spa/, whatever its name, and skips only real files", () => {
    const runs = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });
    for (const url of [
      "/embed/spa/js-spa",
      "/embed/spa/jsmith-spa",
      "/embed/spa/x.png",
      "/embed/events/x.png",
      "/book/oak",
      "/",
    ]) {
      expect(runs(url), url).toBe(true);
    }
    for (const url of ["/embed/spa.js", "/embed/events.js", "/_next/static/a.js", "/favicon.ico"]) {
      expect(runs(url), url).toBe(false);
    }
  });
});

describe("which addresses the proxy runs on", () => {
  const runs = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

  it("skips every file in public/", () => {
    const files = readdirSync("public", { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name).replace(/^public/, ""));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => runs(f))).toEqual([]);
  });

  it("skips Next.js's own files, the icon and the manifest", () => {
    for (const p of [
      "/_next/static/chunks/a.js",
      "/_next/static/media/font.woff2",
      "/_next/image?url=%2Fa.png",
      "/icon.svg",
      "/manifest.webmanifest",
      "/favicon.ico",
    ])
      expect(runs(p), p).toBe(false);
  });

  it("runs on pages whose address ends like a picture", () => {
    for (const p of [
      "/book/x.png",
      "/invite/aaaa.png",
      "/app/oakmere/x.svg",
      "/help/x.webp",
      "/integrations/x.svg",
      "/embed/spa/x.png",
      "/embed/events/x.js",
      "/clock/a.jpg",
      "/icon.svg/x",
      "/sw.js/x",
      "/auth/confirm",
      "/",
      "/sign-in",
    ])
      expect(runs(p), p).toBe(true);
  });
});
