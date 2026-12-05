import { describe, expect, it } from "vitest";
import { mfaLevelFrom } from "./mfa-level";

describe("mfaLevelFrom", () => {
  it("is aal1 → aal1 with no authenticator app", () => {
    expect(mfaLevelFrom("aal1", [])).toEqual({ current: "aal1", next: "aal1" });
    expect(mfaLevelFrom("aal1", undefined)).toEqual({ current: "aal1", next: "aal1" });
  });

  it("asks for the code (next aal2) once an authenticator app is verified", () => {
    expect(mfaLevelFrom("aal1", [{ status: "verified" }])).toEqual({
      current: "aal1",
      next: "aal2",
    });
  });

  it("ignores an authenticator app that was never finished", () => {
    expect(mfaLevelFrom("aal1", [{ status: "unverified" }])).toEqual({
      current: "aal1",
      next: "aal1",
    });
  });

  it("stays aal2 for a session that passed two-step sign-in", () => {
    expect(mfaLevelFrom("aal2", [{ status: "verified" }])).toEqual({
      current: "aal2",
      next: "aal2",
    });
  });
});
