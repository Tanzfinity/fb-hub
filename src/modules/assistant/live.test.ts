import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { CoreStatus } from "@/core/ai/audit";
import { isLiveConfigured, liveSopAnswer, sopLiveDecision } from "./live";

/**
 * Review I2: the live SOP answers go through the AI Core's one gate, so every switch that
 * stops the Copilot stops them too. No test here sends a request: the global-switch cases
 * fail before a client exists, and the per-business cases are decided before any call.
 */

const ok: CoreStatus = {
  paused: false,
  liveMode: true,
  budgetLeft: true,
  monthlyBudgetPence: null,
  usedMillipence: null,
};

const Q = "How do I wash my hands?";

function allOn() {
  vi.stubEnv("AI_CORE_KILL_SWITCH", "");
  vi.stubEnv("AI_CORE_LIVE", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("AI_CORE_RUN_SECRET", "test-run-secret-not-real-0123456789");
}

describe("Live SOP answers and the switches", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("go live only when every switch allows it", async () => {
    allOn();
    expect(
      (
        await sopLiveDecision(
          async () => ok,
          Q,
          async () => true,
        )
      ).live,
    ).toBe(true);
    expect(isLiveConfigured()).toBe(true);
  });

  it.each([
    ["kill switch", () => vi.stubEnv("AI_CORE_KILL_SWITCH", "1")],
    ["AI_CORE_LIVE unset", () => vi.stubEnv("AI_CORE_LIVE", "")],
    ["no key", () => vi.stubEnv("ANTHROPIC_API_KEY", "")],
    ["no run secret", () => vi.stubEnv("AI_CORE_RUN_SECRET", "")],
    ["run secret too short", () => vi.stubEnv("AI_CORE_RUN_SECRET", "short")],
  ])("%s: practice mode, and the provider cannot be called at all", async (_n, flip) => {
    allOn();
    flip();
    expect(
      await sopLiveDecision(
        async () => ok,
        Q,
        async () => true,
      ),
    ).toEqual({ live: false, reason: "flags" });
    expect(isLiveConfigured()).toBe(false);
    await expect(
      liveSopAnswer("How do I wash my hands?", [{ title: "Handwashing", body: "Use soap." }]),
    ).rejects.toMatchObject({ kind: "not_configured" });
  });

  it.each([
    ["business paused", { paused: true }, "paused"],
    ["budget used", { budgetLeft: false }, "budget"],
    ["business in practice mode", { liveMode: false }, "not_live"],
  ] as const)("%s: practice mode", async (_n, s, reason) => {
    allOn();
    expect(
      await sopLiveDecision(
        async () => ({ ...ok, ...s }),
        Q,
        async () => true,
      ),
    ).toEqual({
      live: false,
      reason,
    });
  });

  // Third review (R3): with the stored proof missing or wrong, SOP answers stay in practice.
  it("practice mode when the database does not accept the server's proof", async () => {
    allOn();
    expect(
      await sopLiveDecision(
        async () => ok,
        Q,
        async () => false,
      ),
    ).toEqual({
      live: false,
      reason: "proof",
    });
  });

  // Second review (N5): a protected question never goes to the provider from the SOP path.
  it.each([
    ["Jane is off sick again, what is the policy?"],
    ["What is the pay rate for overtime?"],
    ["Tom injured his hand, what do I do?"],
  ])("protected topic stays in practice mode: %s", async (q) => {
    allOn();
    expect(
      await sopLiveDecision(
        async () => ok,
        q,
        async () => true,
      ),
    ).toEqual({
      live: false,
      reason: "protected_topic",
    });
  });

  it("an operational health question can still go live", async () => {
    allOn();
    expect(
      (
        await sopLiveDecision(
          async () => ok,
          "When is the health inspection?",
          async () => true,
        )
      ).live,
    ).toBe(true);
  });
});
