import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { twoStepOk } from "./two-step";

const ws = (aal: "aal1" | "aal2", is_demo: boolean) => ({
  user: { aal },
  organisation: { is_demo },
});

describe("two-step sign-in", () => {
  it("is asked for in a real business, and never in a demo", () => {
    expect(twoStepOk(ws("aal1", false))).toBe(false);
    expect(twoStepOk(ws("aal2", false))).toBe(true);
    expect(twoStepOk(ws("aal1", true))).toBe(true);
  });

  /**
   * Every file that still looks at the session itself, and why. Anything about a business asks
   * twoStepOk(ws); a new file belongs here only when it is about the person's account.
   */
  const SESSION_ITSELF: Record<string, string> = {
    "src/core/auth.ts": "reads the level from the token; the code that sign-in still owes",
    "src/core/mfa.ts": "whether the person has an app, for the words of the prompt",
    "src/core/two-step.ts": "the one rule",
    "src/core/push-actions.ts": "a device is registered for a person, not for a business",
    "src/components/mfa/mfa-required.tsx":
      "the prompt itself; pages show it only when twoStepOk says no",
    "src/components/mfa/backup-device-prompt.tsx": "asks after a code was typed; never in a demo",
    "src/app/account/security/page.tsx": "the person's own devices",
    "src/app/verify/page.tsx": "where the code is typed",
    "src/app/(auth)/browser-auth.ts": "sign-in, before any business is known",
    "src/app/(auth)/reset-password/page.tsx": "the person's own password",
    "src/app/invite/[token]/actions.ts": "joining a business, before it is theirs",
    "src/app/admin/demos/demos.ts":
      "the Console, not a business: only administrators who gave a code see demos",
    "src/app/admin/regulatory/page.tsx":
      "the Console, not a business: the budget of the explanations needs a code",
    "src/components/app-shell/demo-note.tsx":
      "leaves out the tip about two-step sign-in for somebody who already uses it",
    "src/app/app/[orgSlug]/reports/page.tsx":
      "the words of the prompt, only when twoStepOk says no",
    "src/app/app/[orgSlug]/reports/[key]/page.tsx":
      "the words of the prompt, only when twoStepOk says no",
  };

  it("is decided by the one rule everywhere else", () => {
    const asks =
      /\.aal\b|[=!]==\s*["']aal2["']|getMfaLevel|getAuthenticatorAssuranceLevel|isTwoStepPending/;
    const found = readdirSync("src", { recursive: true, encoding: "utf8" })
      .map((f) => join("src", f).replaceAll("\\", "/"))
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith("src/test/"))
      .filter((f) => asks.test(readFileSync(f, "utf8")));
    expect(found.sort()).toEqual(Object.keys(SESSION_ITSELF).sort());
  });
});
