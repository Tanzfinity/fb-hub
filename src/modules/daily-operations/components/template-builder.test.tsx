import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("../actions", () => ({ saveChecklistTemplate: vi.fn() }));
const { TemplateBuilder } = await import("./template-builder");

const HOUSE = "11111111-1111-4111-8111-111111111111";
const BISTRO = "22222222-2222-4222-8222-222222222222";
const departments = [
  { id: "d-kitchen", name: "Kitchen", location_id: HOUSE, archived_at: null },
  { id: "d-bistro", name: "Bistro floor", location_id: BISTRO, archived_at: null },
  { id: "d-group", name: "Pools", location_id: null, archived_at: null },
  { id: "d-old", name: "Cellar", location_id: HOUSE, archived_at: "2026-12-01T09:00:00Z" },
];

function render(locationId: string | null, departmentId: string | null) {
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <TemplateBuilder
        orgSlug="acme"
        locations={[
          { id: HOUSE, name: "House" },
          { id: BISTRO, name: "Bistro" },
        ]}
        departments={departments}
        allLocations
        initial={{
          templateId: null,
          seen: null,
          locationId,
          departmentId,
          name: "Opening",
          description: "",
          category: "opening",
          frequency: "daily",
          weekdays: [1],
          dueTime: null,
          items: [],
        }}
      />
    </NextIntlClientProvider>,
  );
  const select = html.match(/<select[^>]*id="tpl-department"[^>]*>(.*?)<\/select>/)![1];
  return {
    options: [...select.matchAll(/<option[^>]*>(.*?)<\/option>/g)].map((m) => m[1]),
    payload: JSON.parse(
      html.match(/name="payload" value="([^"]*)"/)![1].replaceAll("&quot;", '"'),
    ) as { departmentId: string | null },
  };
}

describe("TemplateBuilder: department", () => {
  it("offers the property's departments and those covering every property", () => {
    const { options, payload } = render(HOUSE, "d-kitchen");
    expect(options).toEqual(["No department", "Kitchen", "Pools", "Cellar (archived)"]);
    expect(payload.departmentId).toBe("d-kitchen");
  });

  it("offers only departments covering every property when the checklist is for all of them", () => {
    expect(render(null, "d-group").options).toEqual(["No department", "Pools"]);
    expect(render(null, "d-group").payload.departmentId).toBe("d-group");
  });

  it("saves no department when the one chosen does not fit the property", () => {
    expect(render(BISTRO, "d-kitchen").payload.departmentId).toBeNull();
    expect(render(null, "d-kitchen").payload.departmentId).toBeNull();
  });
});
