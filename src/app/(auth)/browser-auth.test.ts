import { beforeEach, describe, expect, it, vi } from "vitest";

/** Signing in and changing a password talk to Supabase Auth from the visitor's own browser. */
type Reply = { data?: unknown; error: null | { code?: string; name?: string; status?: number } };
const s = vi.hoisted(() => ({
  calls: [] as unknown[][],
  signIn: { error: null } as Reply,
  level: { data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null } as Reply,
  update: { error: null } as Reply,
  check: { error: null } as Reply,
  owed: { data: true, error: null } as Reply,
}));
const log =
  (name: string, reply: () => Reply) =>
  async (...args: unknown[]) => {
    s.calls.push([name, ...args]);
    return reply();
  };
vi.mock("@/lib/supabase/client", () => ({
  rememberSignIn: (r: boolean) => s.calls.push(["remember", r]),
  createClient: () => ({
    rpc: async () => s.owed,
    auth: {
      signInWithPassword: log("signIn", () => s.signIn),
      updateUser: log("update", () => s.update),
      mfa: { getAuthenticatorAssuranceLevel: async () => s.level },
    },
  }),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_u: string, _k: string, options: unknown) => ({
    auth: {
      signInWithPassword: log("check", () => s.check),
      signOut: log("checkSignOut", () => ({ error: null })),
    },
    options,
  }),
}));

const { signInWith, changePasswordWith } = await import("./browser-auth");
const go = vi.fn(async () => {});
const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};
const good = { email: " Zoe@Example.test ", password: "hunter2hunter", next: "/app/x?tab=1" };

beforeEach(() => {
  s.calls = [];
  s.signIn = s.update = s.check = { error: null };
  s.level = { data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null };
  s.owed = { data: true, error: null };
  go.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("signing in", () => {
  it("goes to the page asked for, with the choice to stay signed in made first", async () => {
    await signInWith(form({ ...good, remember: "on" }), go);
    expect(s.calls).toEqual([
      ["remember", true],
      ["signIn", { email: "zoe@example.test", password: "hunter2hunter" }],
    ]);
    expect(go).toHaveBeenCalledWith("/app/x?tab=1");
    s.calls = [];
    await signInWith(form(good), go);
    expect(s.calls[0]).toEqual(["remember", false]);
  });

  it("never leaves this site", async () => {
    await signInWith(form({ ...good, next: "//evil.test" }), go);
    expect(go).toHaveBeenCalledWith("/app");
  });

  it("asks people with an authenticator app for the code first", async () => {
    s.level = { data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null };
    await signInWith(form(good), go);
    expect(go).toHaveBeenCalledWith("/verify?next=%2Fapp%2Fx%3Ftab%3D1");
  });

  it("doesn't ask somebody who only uses demos, whatever app a visitor added", async () => {
    s.level = { data: { currentLevel: "aal1", nextLevel: "aal2" }, error: null };
    s.owed = { data: false, error: null };
    await signInWith(form(good), go);
    expect(go).toHaveBeenCalledWith("/app/x?tab=1");
    // no answer: the code is asked for
    s.owed = { data: null, error: { code: "XX000" } };
    await signInWith(form(good), go);
    expect(go).toHaveBeenLastCalledWith("/verify?next=%2Fapp%2Fx%3Ftab%3D1");
  });

  it("keeps the email typed and gives the same reasons as before", async () => {
    for (const [code, error] of [
      ["invalid_credentials", "invalidCredentials"],
      ["email_not_confirmed", "emailNotConfirmed"],
      ["over_request_rate_limit", "rateLimited"],
      ["something_else", "generic"],
    ]) {
      s.signIn = { error: { code } };
      expect(await signInWith(form({ ...good, remember: "on" }), go)).toEqual({
        error,
        values: { email: " Zoe@Example.test " },
      });
      expect(s.calls.at(-1)).toEqual(["remember", false]);
    }
    expect(go).not.toHaveBeenCalled();
  });

  it("asks Supabase nothing when a field is wrong", async () => {
    const state = await signInWith(form({ email: "x", password: "" }), go);
    expect(state.fieldErrors).toMatchObject({ email: "email", password: "required" });
    expect(s.calls).toEqual([]);
  });
});

describe("changing a password", () => {
  const fields = { password: "newpassword1", currentPassword: "hunter2hunter" };

  it("checks the current password first, without touching this session", async () => {
    await changePasswordWith(form(fields), "a@example.test", go);
    expect(s.calls.map((c) => c[0])).toEqual(["check", "checkSignOut", "update"]);
    expect(s.calls[1][1]).toEqual({ scope: "local" });
    expect(s.calls[2][1]).toEqual({ password: "newpassword1", current_password: "hunter2hunter" });
    expect(go).toHaveBeenCalledWith("/app");
  });

  it("changes nothing when it is wrong or missing", async () => {
    s.check = { error: { code: "invalid_credentials" } };
    expect(await changePasswordWith(form(fields), "a@example.test", go)).toEqual({
      fieldErrors: { currentPassword: "wrongPassword" },
    });
    expect(
      await changePasswordWith(form({ password: "newpassword1" }), "a@example.test", go),
    ).toEqual({ fieldErrors: { currentPassword: "required" } });
    s.check = { error: { code: "over_request_rate_limit" } };
    expect(await changePasswordWith(form(fields), "a@example.test", go)).toEqual({
      error: "rateLimited",
    });
    expect(s.calls.map((c) => c[0])).not.toContain("update");
  });

  it("does not ask for it after a reset link", async () => {
    await changePasswordWith(form({ password: "newpassword1" }), null, go);
    expect(s.calls).toEqual([["update", { password: "newpassword1" }]]);
  });

  it("explains an expired link, the same password, and Supabase's own rules", async () => {
    for (const [error, expected] of [
      [{ name: "AuthSessionMissingError", status: 400 }, "linkInvalid"],
      [{ code: "same_password" }, "samePassword"],
      [{ code: "weak_password" }, "weakPassword"],
      [{ code: "current_password_required" }, "resetInstead"],
      [{ code: "reauthentication_needed" }, "resetInstead"],
    ] as const) {
      s.update = { error };
      expect(await changePasswordWith(form({ password: "newpassword1" }), null, go)).toEqual({
        error: expected,
      });
    }
  });
});
