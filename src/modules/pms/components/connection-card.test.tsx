import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { Alert } from "@/components/ui/feedback";
import type { PmsConnection } from "../queries";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "pms" }),
}));
vi.mock("../actions", () => ({
  saveConnection: vi.fn(),
  setRooms: vi.fn(),
  syncNow: vi.fn(),
  disconnect: vi.fn(),
}));

const { ConnectionCard } = await import("./connection-card");

function connection(overrides: Partial<PmsConnection> = {}): PmsConnection {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    location_id: "11111111-1111-4111-8111-111111111111",
    mode: "live",
    enabled: true,
    site_id: "SITE01",
    interface_id: 7,
    operator_code: "OPS",
    endpoint_key: "rezlynx_gateway",
    rooms_to_sell: 48,
    last_synced_at: "2026-12-06T10:00:00Z",
    last_status: "error",
    last_error_code: "timeout",
    ...overrides,
  };
}

async function render(conn: PmsConnection | null) {
  const node = await ConnectionCard({
    orgSlug: "oakmere",
    property: { id: "11111111-1111-4111-8111-111111111111", name: "Oakmere House" },
    connection: conn,
    canSetPassword: true,
    mfa: null,
  });
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      {node}
    </NextIntlClientProvider>,
  );
}

describe("Alert live regions", () => {
  it("is a live region by default and not one with live={false}", () => {
    expect(renderToStaticMarkup(<Alert tone="danger">x</Alert>)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Alert tone="warning">x</Alert>)).toContain('role="status"');
    const quiet = renderToStaticMarkup(
      <Alert tone="danger" live={false}>
        x
      </Alert>,
    );
    expect(quiet).not.toContain("role=");
  });
});

describe("ConnectionCard", () => {
  it("shows a stored sync failure without a live region, so it is not announced on every load", async () => {
    const html = await render(connection());
    expect(html).toContain(messages.pms.status.timeout);
    expect(html).not.toContain('role="alert"');
  });

  it("shows a stored partial sync without a live region", async () => {
    const html = await render(connection({ last_status: "partial", last_error_code: null }));
    expect(html).toContain(messages.pms.partialNote);
    expect(html).not.toContain('role="status"');
  });
});
