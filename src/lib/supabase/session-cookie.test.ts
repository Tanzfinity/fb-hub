import { describe, expect, it } from "vitest";
import {
  REMEMBER_COOKIE,
  REMEMBER_MAX_AGE,
  authCookieOptions,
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
    const o = authCookieOptions(supabaseDefault, false);
    expect(o.maxAge).toBeUndefined();
    expect(o.expires).toBeUndefined();
    expect(o.path).toBe("/");
  });

  it("lasts 30 days when they chose to stay signed in", () => {
    expect(authCookieOptions(supabaseDefault, true).maxAge).toBe(REMEMBER_MAX_AGE);
    expect(REMEMBER_MAX_AGE).toBe(30 * 24 * 60 * 60);
  });

  it("never turns a removal into a cookie that stays", () => {
    expect(authCookieOptions({ ...supabaseDefault, maxAge: 0 }, true).maxAge).toBe(0);
    expect(authCookieOptions({ ...supabaseDefault, maxAge: 0 }, false).maxAge).toBe(0);
  });

  it("reads the choice from the remember cookie", () => {
    expect(wantsToStaySignedIn([{ name: REMEMBER_COOKIE, value: "1" }])).toBe(true);
    expect(wantsToStaySignedIn([{ name: REMEMBER_COOKIE, value: "0" }])).toBe(false);
    expect(wantsToStaySignedIn([])).toBe(false);
  });
});
