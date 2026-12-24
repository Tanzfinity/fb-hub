import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { ProviderInfo } from "@/core/integrations/labels";
import type { IntegrationConnection } from "@/core/integrations/queries";

vi.mock("server-only", () => ({}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "integrationSettings" }),
}));
vi.mock("@/core/integrations/actions", () => ({
  saveIntegrationSettings: vi.fn(),
  setIntegrationStatus: vi.fn(),
  setIntegrationCredential: vi.fn(),
  deleteIntegrationConnection: vi.fn(),
  requestIntegrationSync: vi.fn(),
}));

const { ConnectionsSection } = await import("./connections-section");
const { mockConfigJson, mockSettings } = await import("./connection-forms");

const PLACE = { id: "11111111-1111-4111-8111-111111111111", name: "Oakmere House" };

function provider(key: string, o: Partial<ProviderInfo> = {}): ProviderInfo {
  return {
    provider: key,
    kind: key === "rezlynx" ? "pms" : "pms",
    isMock: key.startsWith("mock_"),
    supportsWebhooks: false,
    providerEnabled: false,
    platformOn: false,
    mocksAllowed: false,
    ...o,
  };
}

function connection(o: Partial<IntegrationConnection> = {}): IntegrationConnection {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    location_id: null,
    provider: "mock_pms",
    status: "active",
    config: { simulate: "none", reference: "A1" },
    last_synced_at: "2026-12-06T10:00:00Z",
    last_error_code: null,
    hasCredential: false,
    hasSigningSecret: false,
    ...o,
  };
}

async function render(
  providers: ProviderInfo[],
  connections: IntegrationConnection[] = [],
  canUseMfa = true,
) {
  const node = await ConnectionsSection({
    orgSlug: "oakmere",
    overview: { providers, connections },
    places: [PLACE],
    canUseMfa,
    mfa: <p>MFA-PROMPT</p>,
  });
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
}

describe("ConnectionsSection", () => {
  it("hides the test-only connections from customers", async () => {
    const mocks = ["pms", "pos", "accounting", "payroll", "hr", "calendar", "reviews"].map((k) =>
      provider(`mock_${k}`),
    );
    const html = await render([provider("rezlynx"), ...mocks]);
    expect(html).toContain("RezLynx");
    expect(html).not.toContain("mock_");
    expect(html).not.toMatch(/mock|test only/i);
  });

  it("still shows a test-only connection that is already set up, so it can be managed", async () => {
    const html = await render([provider("mock_pms"), provider("mock_pos")], [connection()]);
    expect(html.match(/<li data-provider=/g)).toHaveLength(1);
    expect(html).toContain('data-provider="mock_pms"');
    expect(html).toContain("Mock (test only)");
    for (const control of ["Pause", "Remove connection", "Change settings"])
      expect(html).toContain(control);
  });

  it("shows the test-only connections where test data is switched on (development)", async () => {
    const on = { providerEnabled: true, mocksAllowed: true, platformOn: true };
    const html = await render([provider("mock_pms", on), provider("mock_pos", on)]);
    expect(html.match(/<li data-provider=/g)).toHaveLength(2);
  });

  it("labels everything as not available while every switch is off, and says integrations are off", async () => {
    const html = await render([provider("rezlynx")]);
    expect(html).toContain("Not available yet");
    expect(html).toContain("Integrations are switched off for Taventra Hub");
    // nothing to add while unavailable
    expect(html).not.toContain("Add a connection");
    expect(html).toContain("Hotels connect RezLynx in the hotel system section");
  });

  it("offers a new connection for an available mock, and never for a real provider", async () => {
    const on = { providerEnabled: true, mocksAllowed: true, platformOn: true };
    const html = await render([provider("rezlynx", on), provider("mock_pms", on)]);
    expect(html.match(/Add a connection/g)?.length).toBe(1);
  });

  it("never shows a switched-on mock as live", async () => {
    const on = { providerEnabled: true, mocksAllowed: true, platformOn: true };
    const html = await render([provider("mock_pms", on)], [connection()]);
    expect(html).toContain("On (test data only)");
    expect(html).toContain("Mock (test only)");
    expect(html).not.toMatch(/>Live</i);
    expect(html).toContain("Whole business");
    expect(html).toContain("Sync now");
    expect(html).toContain("Pause");
  });

  it("labels a paused connection disabled and offers to switch it on", async () => {
    const on = { providerEnabled: true, mocksAllowed: true, platformOn: true };
    const html = await render(
      [provider("mock_pms", on)],
      [connection({ status: "disabled", location_id: PLACE.id })],
    );
    expect(html).toContain("Disabled");
    expect(html).toContain("Switch on");
    expect(html).not.toContain("Sync now");
    expect(html).toContain(PLACE.name);
  });

  it("still renders a provider or kind that has no message yet, by its key", async () => {
    const html = await render([provider("future_pos", { kind: "future_kind", isMock: false })]);
    expect(html).toContain("future_pos");
    expect(html).toContain("future_kind");
    expect(html).not.toContain("providers.future_pos");
    expect(html).not.toContain("kinds.future_kind");
  });

  it("shows a real provider's connection without a credential as awaiting credentials", async () => {
    const html = await render(
      [provider("rezlynx", { providerEnabled: true, platformOn: true })],
      [connection({ provider: "rezlynx", config: {} })],
    );
    expect(html).toContain("Awaiting credentials");
  });

  it("says storing a credential and removing need two-step sign-in", async () => {
    const on = { providerEnabled: true, mocksAllowed: true, platformOn: true };
    const html = await render([provider("mock_pms", on)], [connection()], false);
    expect(html).toContain("Storing one needs two-step sign-in");
    expect(html).toContain("Remove connection");
  });
});

describe("mock settings", () => {
  it("reads saved settings with safe defaults", () => {
    expect(mockSettings({ simulate: "timeout", reference: "X" })).toEqual({
      simulate: "timeout",
      reference: "X",
    });
    expect(mockSettings({ simulate: "explode" })).toEqual({ simulate: "none", reference: "" });
    expect(mockSettings(null)).toEqual({ simulate: "none", reference: "" });
  });

  it("builds the settings JSON without an empty reference", () => {
    expect(JSON.parse(mockConfigJson({ simulate: "none", reference: "  " }))).toEqual({
      simulate: "none",
    });
    expect(JSON.parse(mockConfigJson({ simulate: "fault", reference: " A1 " }))).toEqual({
      simulate: "fault",
      reference: "A1",
    });
  });
});
