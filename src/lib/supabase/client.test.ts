import { afterEach, describe, expect, it, vi } from "vitest";

type Written = { name: string; value: string; options: object }[];
const s = vi.hoisted(() => ({ setAll: null as null | ((c: Written) => void) }));
vi.mock("@supabase/ssr", () => ({
  createBrowserClient: (
    _u: string,
    _k: string,
    o: { cookies: { setAll: (c: Written) => void } },
  ) => {
    s.setAll = o.cookies.setAll;
    return {};
  },
}));
const { createClient } = await import("./client");

afterEach(() => vi.unstubAllGlobals());

describe("the browser's own sign-in cookie", () => {
  const write = (cookies: Written) => {
    const jar: string[] = [];
    vi.stubGlobal("window", { location: { protocol: "https:" } });
    vi.stubGlobal("document", {
      get cookie() {
        return "";
      },
      set cookie(v: string) {
        jar.push(v);
      },
    });
    createClient();
    s.setAll!(cookies);
    return jar;
  };

  it("leaves a mark that asks the server to set it again, after the cookie itself", () => {
    const jar = write([{ name: "sb-abc-auth-token", value: "x", options: { path: "/" } }]);
    expect(jar.map((c) => c.split("=")[0])).toEqual(["sb-abc-auth-token", "fbhub-session-new"]);
    expect(jar[1]).toBe("fbhub-session-new=1; Path=/; Max-Age=3600; SameSite=lax; Secure");
  });

  it("takes the mark away with the session", () => {
    const jar = write([
      { name: "sb-abc-auth-token", value: "", options: { path: "/", maxAge: 0 } },
    ]);
    expect(jar[1]).toMatch(/^fbhub-session-new=; Path=\/; Max-Age=0/);
  });
});
