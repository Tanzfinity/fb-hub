import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

type SetAll = (
  cookies: { name: string; value: string; options: object }[],
  headers: object,
) => void;
const s = vi.hoisted(() => ({
  claims: null as null | Record<string, unknown>,
  /** Set to make the session renew during the request. */
  renew: null as null | ((setAll: SetAll) => void),
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_u: string, _k: string, o: { cookies: { setAll: SetAll } }) => ({
    auth: {
      getClaims: async () => {
        s.renew?.(o.cookies.setAll);
        return { data: s.claims ? { claims: s.claims } : null };
      },
    },
  }),
}));

const { updateSession } = await import("./proxy");

const inAnHour = () => Math.floor(Date.now() / 1000) + 3600;
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.test";
  s.claims = { sub: "u1", exp: inAnHour() };
  s.renew = null;
});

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

describe("a page that was made for somebody else", () => {
  const post = (headers: Record<string, string>, path = "/app/x/food-safety") =>
    updateSession(new NextRequest(`https://hub.test${path}`, { method: "POST", headers }));

  it("nothing of it is done as the person who is signed in now, also where they have no access", async () => {
    for (const path of ["/app/x/food-safety", "/account/terms", "/admin/plans"]) {
      const res = await post({ "next-action": "abc", "x-page-person": "u2" }, path);
      expect(res.status).toBe(409);
      expect(res.headers.get("content-type")).toBe("text/plain");
      expect(await res.text()).toBe("OTHER_PERSON");
    }
  });

  it("the person's own page goes on, and so does one that doesn't say", async () => {
    for (const headers of [{ "x-page-person": "u1" }, {}] as Record<string, string>[])
      expect((await post({ "next-action": "abc", ...headers })).status).toBe(200);
  });

  it("the id is only compared: signed out stays signed out, whatever it says", async () => {
    s.claims = null;
    expect((await post({ "next-action": "abc", "x-page-person": "u1" })).status).toBe(401);
  });
});

describe("without a session", () => {
  const post = (headers: Record<string, string>) =>
    updateSession(new NextRequest("https://hub.test/app/x/tasks", { method: "POST", headers }));
  beforeEach(() => void (s.claims = null));

  it("a form of an open page is told so, and the page with what was typed stays", async () => {
    const res = await post({ "next-action": "abc" });
    expect(res.status).toBe(401);
    // Next hands the text of an error on only for exactly this type.
    expect(res.headers.get("content-type")).toBe("text/plain");
    expect(await res.text()).toBe("SIGNED_OUT");
  });

  it("anything else goes to the sign-in page", async () => {
    const res = await post({});
    expect(res.headers.get("location")).toBe("https://hub.test/sign-in?next=%2Fapp%2Fx%2Ftasks");
  });
});

/** Safari keeps a cookie written by a page for 7 days at most; one the server sets lasts as asked. */
describe("a session the browser wrote itself", () => {
  const written =
    "sb-abc-auth-token.0=base64-AAA; sb-abc-auth-token.1=BBB; fbhub-session-new=1; other=x; sb-abc-auth-token-code-verifier=v";
  const open = (cookie: string, headers: Record<string, string> = {}, path = "/app/x") =>
    updateSession(
      new NextRequest(`https://hub.test${path}`, {
        headers: {
          cookie,
          "x-forwarded-proto": "https",
          "sec-fetch-dest": "document",
          ...headers,
        },
      }),
    );
  const set = (res: Response) =>
    Object.fromEntries(res.headers.getSetCookie().map((c) => [c.split("=")[0], c]));

  it("is set again by the server on the first page load, for 30 days when kept signed in", async () => {
    const res = await open(`${written}; fbhub-remember=1`);
    const c = set(res);
    expect(Object.keys(c).sort()).toEqual([
      "fbhub-remember",
      "fbhub-session-new",
      "sb-abc-auth-token.0",
      "sb-abc-auth-token.1",
    ]);
    expect(c["sb-abc-auth-token.0"]).toMatch(/^sb-abc-auth-token\.0=base64-AAA;/);
    for (const name of ["sb-abc-auth-token.0", "sb-abc-auth-token.1", "fbhub-remember"]) {
      expect(c[name]).toMatch(/Path=\//);
      expect(c[name]).toMatch(/Max-Age=2592000/);
      expect(c[name]).toMatch(/SameSite=lax/i);
      expect(c[name]).toMatch(/Secure/);
      expect(c[name]).not.toMatch(/HttpOnly/i);
    }
    // Both: Next.js drops "Max-Age=0" when it copies cookies onto a redirect.
    expect(c["fbhub-session-new"]).toMatch(/Max-Age=0/);
    expect(c["fbhub-session-new"]).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(res.headers.get("cache-control")).toMatch(/private.*no-store/);
  });

  it("still ends with the browser when not kept signed in", async () => {
    const c = set(await open(written));
    expect(c["sb-abc-auth-token.0"]).not.toMatch(/Max-Age|Expires/);
    expect(c["sb-abc-auth-token.1"]).not.toMatch(/Max-Age|Expires/);
    expect(c["fbhub-remember"]).toBeUndefined();
  });

  it("happens once, not on every request", async () => {
    const res = await open("sb-abc-auth-token=base64-AAA; fbhub-remember=1");
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("does nothing for a mark already emptied", async () => {
    const res = await open(written.replace("fbhub-session-new=1", "fbhub-session-new="));
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("never happens on Next.js's own reads, prefetches, fetches or posts", async () => {
    for (const headers of <Record<string, string>[]>[
      { "sec-fetch-dest": "empty" },
      { "sec-purpose": "prefetch" },
      { "sec-purpose": "prefetch;prerender" },
      { "sec-fetch-dest": "iframe" },
    ])
      expect((await open(written, headers)).headers.getSetCookie()).toEqual([]);
    const post = new NextRequest("https://hub.test/sign-in", {
      method: "POST",
      headers: { cookie: written, "sec-fetch-dest": "document" },
    });
    expect((await updateSession(post)).headers.getSetCookie()).toEqual([]);
  });

  it("works in browsers that do not say what a request is for", async () => {
    const plain = (accept: string) =>
      updateSession(
        new NextRequest("https://hub.test/app/x", { headers: { cookie: written, accept } }),
      );
    expect((await plain("text/html,*/*")).headers.getSetCookie().length).toBeGreaterThan(0);
    expect((await plain("*/*")).headers.getSetCookie()).toEqual([]);
  });

  it("never puts an older session over one renewed in the same request", async () => {
    s.renew = (setAll) =>
      setAll([{ name: "sb-abc-auth-token", value: "NEW", options: { path: "/" } }], {});
    const c = set(await open(written));
    expect(c["sb-abc-auth-token"]).toMatch(/=NEW/);
    expect(c["sb-abc-auth-token.0"]).toBeUndefined();
    expect(c["fbhub-session-new"]).toMatch(/Max-Age=0|1970/);
  });

  it("waits when the session is about to renew, which another tab may be doing", async () => {
    s.claims = { sub: "u1", exp: Math.floor(Date.now() / 1000) + 120 };
    expect((await open(written)).headers.getSetCookie()).toEqual([]);
  });

  it("brings nothing back after signing out", async () => {
    s.claims = null;
    const c = set(await open(written, {}, "/sign-in"));
    expect(Object.keys(c)).toEqual(["fbhub-session-new"]);
  });

  it("also travels with a redirect", async () => {
    const res = await open(written, {}, "/sign-in?next=/app/x");
    expect(res.status).toBe(307);
    expect(Object.keys(set(res))).toContain("sb-abc-auth-token.0");
  });
});
