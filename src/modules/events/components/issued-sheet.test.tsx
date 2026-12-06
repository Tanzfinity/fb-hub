import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { SheetSnapshot } from "../constants";
import { IssuedSheet } from "./issued-sheet";

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getTranslations: async (ns: string) =>
      createTranslator({ locale: "en-GB", messages, namespace: ns as never }),
  };
});
vi.mock("../actions", () => ({ menuLink: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));

const base: SheetSnapshot = {
  title: "Smith wedding",
  event_type: "wedding",
  starts_at: "2026-12-12T12:00:00Z",
  ends_at: "2026-12-12T22:00:00Z",
  guests: 80,
  final_guests: null,
  layout: null,
  team_notes: null,
  location: null,
  space: null,
  coordinator: null,
  lines: [],
  dietary: [],
};

async function render(snapshot: SheetSnapshot) {
  const el = await IssuedSheet({
    snapshot,
    version: 1,
    issuedAt: "2026-12-05T10:00:00Z",
    issuedBy: null,
    changeNote: null,
    orgSlug: "o",
    menu: { kind: "none" },
  });
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {el}
    </NextIntlClientProvider>,
  );
}

describe("issued sheet extra details", () => {
  it("shows the block when the snapshot has fields", async () => {
    const html = await render({ ...base, fields: [{ name: "Cake", value: "Three tier" }] });
    expect(html).toContain("Extra details");
    expect(html).toContain("Cake");
    expect(html).toContain("Three tier");
  });
  it("leaves the block out for older snapshots without fields, or with none", async () => {
    expect(await render(base)).not.toContain("Extra details");
    expect(await render({ ...base, fields: [] })).not.toContain("Extra details");
  });
});
