import { describe, expect, it } from "vitest";
import { cameFromResetLink } from "./recovery-session";

const now = 1_800_000_000;
const at = (method: string, secondsAgo = 60) => ({ method, timestamp: now - secondsAgo });

describe("cameFromResetLink", () => {
  it("is true for a session opened by a reset link in the last hour", () => {
    expect(cameFromResetLink([at("recovery")], now)).toBe(true);
    // A link that carries a token hash instead of a code: Supabase Auth calls it "otp".
    expect(cameFromResetLink([at("otp")], now)).toBe(true);
    expect(cameFromResetLink([at("totp", 5), at("recovery")], now)).toBe(true);
  });
  it("is false for a password session, an old link, or a token that does not say", () => {
    expect(cameFromResetLink([at("password")], now)).toBe(false);
    expect(cameFromResetLink([at("totp"), at("password")], now)).toBe(false);
    expect(cameFromResetLink([at("recovery", 3700)], now)).toBe(false);
    expect(cameFromResetLink([at("email/signup")], now)).toBe(false);
    for (const amr of [undefined, null, [], "recovery", ["recovery"], [{ method: "recovery" }]])
      expect(cameFromResetLink(amr, now)).toBe(false);
  });
});
