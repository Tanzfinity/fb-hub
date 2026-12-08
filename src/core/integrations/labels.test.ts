import { describe, expect, it } from "vitest";
import { connectionLabel, providerAvailable, providerBadges, type ProviderInfo } from "./labels";

const provider = (o: Partial<ProviderInfo> = {}): ProviderInfo => ({
  provider: "mock_pms",
  kind: "pms",
  isMock: true,
  supportsWebhooks: true,
  providerEnabled: false,
  platformOn: false,
  mocksAllowed: false,
  ...o,
});

describe("providerAvailable", () => {
  it("is false while the provider is switched off", () => {
    expect(providerAvailable(provider({ platformOn: true, mocksAllowed: true }))).toBe(false);
  });
  it("needs mocks allowed for a mock", () => {
    expect(providerAvailable(provider({ providerEnabled: true }))).toBe(false);
    expect(providerAvailable(provider({ providerEnabled: true, mocksAllowed: true }))).toBe(true);
  });
  it("does not need mocks allowed for a real provider", () => {
    expect(
      providerAvailable(provider({ provider: "rezlynx", isMock: false, providerEnabled: true })),
    ).toBe(true);
  });
});

describe("providerBadges", () => {
  it("labels a mock as a mock, always, and as not available while off", () => {
    expect(providerBadges(provider())).toEqual(["notAvailable", "mock"]);
    expect(providerBadges(provider({ providerEnabled: true, mocksAllowed: true }))).toEqual([
      "mock",
    ]);
  });
  it("gives a real provider that is off only 'not available yet'", () => {
    expect(providerBadges(provider({ provider: "rezlynx", isMock: false }))).toEqual([
      "notAvailable",
    ]);
  });
});

describe("connectionLabel", () => {
  const on = provider({ providerEnabled: true, mocksAllowed: true, platformOn: true });
  it("asks for credentials first when the provider needs them and none is stored", () => {
    expect(
      connectionLabel({
        status: "active",
        provider: on,
        requiresCredential: true,
        hasCredential: false,
      }),
    ).toBe("awaitingCredentials");
  });
  it("calls a connection that is not switched on disabled", () => {
    for (const status of ["disabled", "configured"] as const) {
      expect(
        connectionLabel({ status, provider: on, requiresCredential: false, hasCredential: false }),
      ).toBe("disabled");
    }
  });
  it("shows a switched-on connection as not available while the provider is off", () => {
    expect(
      connectionLabel({
        status: "active",
        provider: provider(),
        requiresCredential: false,
        hasCredential: false,
      }),
    ).toBe("notAvailable");
  });
  it("never shows a mock as live", () => {
    expect(
      connectionLabel({
        status: "active",
        provider: on,
        requiresCredential: false,
        hasCredential: false,
      }),
    ).toBe("mockOn");
  });
  it("shows a real provider as on, and failures as errors", () => {
    const real = { ...on, provider: "rezlynx", isMock: false };
    expect(
      connectionLabel({
        status: "active",
        provider: real,
        requiresCredential: true,
        hasCredential: true,
      }),
    ).toBe("on");
    expect(
      connectionLabel({
        status: "error",
        provider: on,
        requiresCredential: false,
        hasCredential: false,
      }),
    ).toBe("error");
  });
  it("shows a switched-on connection as paused while the platform switch is off", () => {
    expect(
      connectionLabel({
        status: "active",
        provider: { ...on, platformOn: false },
        requiresCredential: false,
        hasCredential: false,
      }),
    ).toBe("paused");
  });
});
