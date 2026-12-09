// Honest labels for Settings → Integrations → Connections. A mock is always labelled
// "Mock (test only)" and a switched-on mock connection "On (test data only)": nothing here
// ever calls a mock live. Pure functions, so the rules are tested on their own.
import type { ConnectionStatus } from "./types.ts";

/** One provider as integration_overview (20261209410200) returns it. */
export type ProviderInfo = {
  provider: string;
  kind: string;
  isMock: boolean;
  supportsWebhooks: boolean;
  /** The provider's platform switch (private.integration_providers.enabled). */
  providerEnabled: boolean;
  /** The integrations_enabled kill switch. */
  platformOn: boolean;
  /** integrations_allow_mocks. */
  mocksAllowed: boolean;
};

export type ProviderBadge = "notAvailable" | "mock";
export type ConnectionLabel =
  "awaitingCredentials" | "disabled" | "notAvailable" | "paused" | "mockOn" | "on" | "error";

/** A business can set up and switch on a connection to this provider. */
export function providerAvailable(p: ProviderInfo): boolean {
  return p.providerEnabled && (!p.isMock || p.mocksAllowed);
}

export function providerBadges(p: ProviderInfo): ProviderBadge[] {
  const badges: ProviderBadge[] = [];
  if (!providerAvailable(p)) badges.push("notAvailable");
  if (p.isMock) badges.push("mock");
  return badges;
}

export function connectionLabel(c: {
  status: ConnectionStatus;
  provider: ProviderInfo;
  requiresCredential: boolean;
  hasCredential: boolean;
}): ConnectionLabel {
  if (c.requiresCredential && !c.hasCredential) return "awaitingCredentials";
  if (c.status === "disabled" || c.status === "configured") return "disabled";
  if (!providerAvailable(c.provider)) return "notAvailable";
  if (!c.provider.platformOn) return "paused";
  if (c.status === "error") return "error";
  return c.provider.isMock ? "mockOn" : "on";
}

export const LABEL_TONE: Record<
  ConnectionLabel | ProviderBadge,
  "neutral" | "success" | "warning" | "danger" | "info"
> = {
  awaitingCredentials: "warning",
  disabled: "neutral",
  notAvailable: "neutral",
  paused: "warning",
  mockOn: "info",
  on: "success",
  error: "danger",
  mock: "info",
};
