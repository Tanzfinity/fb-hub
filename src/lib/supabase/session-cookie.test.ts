import { describe, expect, it } from "vitest";
import {
  REMEMBER_COOKIE,
  REMEMBER_MAX_AGE,
  authCookieOptions,
  isHttps,
  rememberCookieOptions,
  wantsToStaySignedIn,
} from "./session-cookie";

const supabaseDefault: { maxAge: number; expires?: Date; [k: string]: unknown } = {
  path: "/",
  sameSite: "lax",
  httpOnly: false,
  maxAge: 400 * 24 * 60 * 60,
};

describe("sign-in cookie lifetime", () => {
  it("is a browser-session cookie unless the person chose to stay signed in", () => {
    const o = authCookieOptions(supabaseDefault, false, true);
    expect(o.maxAge).toBeUndefined();
    expect(o.expires).toBeUndefined();
    expect(o.path).toBe("/");
  });

  it("lasts 30 days when they chose to stay signed in", () => {
    expect(authCookieOptions(supabaseDefault, true, true).maxAge).toBe(REMEMBER_MAX_AGE);
    expect(REMEMBER_MAX_AGE).toBe(30 * 24 * 60 * 60);
  });

  it("never turns a removal into a cookie that stays", () => {
    expect(authCookieOptions({ ...supabaseDefault, maxAge: 0 }, true, true).maxAge).toBe(0);
    expect(authCookieOptions({ ...supabaseDefault, maxAge: 0 }, false, true).maxAge).toBe(0);
  });

  it("reads the choice from the remember cookie", () => {
    expect(wantsToStaySignedIn([{ name: REMEMBER_COOKIE, value: "1" }])).toBe(true);
    expect(wantsToStaySignedIn([{ name: REMEMBER_COOKIE, value: "0" }])).toBe(false);
    expect(wantsToStaySignedIn([])).toBe(false);
  });
});

describe("sign-in cookie over https", () => {
  it("is only ever sent over https when the site is on https", () => {
    expect(authCookieOptions(supabaseDefault, false, true).secure).toBe(true);
    expect(authCookieOptions(supabaseDefault, true, true).secure).toBe(true);
    expect(authCookieOptions({ ...supabaseDefault, maxAge: 0 }, true, true).secure).toBe(true);
    expect(rememberCookieOptions(true).secure).toBe(true);
  });

  it("still works on http, for local use", () => {
    expect(authCookieOptions(supabaseDefault, false, false).secure).toBe(false);
    expect(rememberCookieOptions(false).secure).toBe(false);
  });

  it("goes by the address the visitor used, not the one behind the host's proxy", () => {
    const h = (v?: string) => new Headers(v ? { "x-forwarded-proto": v } : {});
    expect(isHttps(h("https"))).toBe(true);
    expect(isHttps(h("https,http"))).toBe(true);
    expect(isHttps(h("http"))).toBe(false);
    expect(isHttps(h())).toBe(false);
  });
});
