import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { TemplateEditor } from "./template-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("../actions", () => ({ saveTemplate: async () => ({}) }));

const field = { id: "11111111-1111-4111-8111-111111111111", name: "Cake", position: 1 };

function render() {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <TemplateEditor
        orgSlug="acme"
        settingsHref="/app/acme/events/settings"
        fields={[{ ...field, archived_at: null }]}
        template={{
          id: null,
          name: "Wedding",
          eventType: null,
          fieldValues: { [field.id]: "Lemon" },
          lines: [],
        }}
      />
    </NextIntlClientProvider>,
  );
}

describe("TemplateEditor before JavaScript loads", () => {
  it("disables the answers, lines and Save, so nothing typed can be silently dropped", () => {
    const html = render();
    const fieldsets = html.match(/<fieldset[^>]*>/g) ?? [];
    expect(fieldsets).toHaveLength(2);
    for (const tag of fieldsets) {
      expect(tag).toMatch(/\sdisabled/);
      expect(tag).toContain('aria-busy="true"');
    }
    expect(html).toContain(messages.events.settings.templates.loading);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it("still shows the saved name and answers", () => {
    const html = render();
    expect(html).toContain('value="Wedding"');
    expect(html).toContain('value="Lemon"');
  });
});
