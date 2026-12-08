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

function allOn() {
  vi.stubEnv("AI_CORE_KILL_SWITCH", "");
  vi.stubEnv("AI_CORE_LIVE", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
}

describe("Live SOP answers and the switches", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("go live only when every switch allows it", async () => {
    allOn();
    expect((await sopLiveDecision(async () => ok)).live).toBe(true);
    expect(isLiveConfigured()).toBe(true);
  });

  it.each([
    ["kill switch", () => vi.stubEnv("AI_CORE_KILL_SWITCH", "1")],
    ["AI_CORE_LIVE unset", () => vi.stubEnv("AI_CORE_LIVE", "")],
    ["no key", () => vi.stubEnv("ANTHROPIC_API_KEY", "")],
  ])("%s: practice mode, and the provider cannot be called at all", async (_n, flip) => {
    allOn();
    flip();
    expect(await sopLiveDecision(async () => ok)).toEqual({ live: false, reason: "flags" });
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
    expect(await sopLiveDecision(async () => ({ ...ok, ...s }))).toEqual({ live: false, reason });
  });
});
