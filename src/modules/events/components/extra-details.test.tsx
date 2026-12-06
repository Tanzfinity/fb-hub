import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { ExtraDetails } from "./extra-details";

const fields = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Cake",
    position: 1,
    archived_at: null,
    retired: false,
  },
];

function render() {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <ExtraDetails fields={fields} initial={{ [fields[0].id]: "Lemon" }} />
    </NextIntlClientProvider>,
  );
}

describe("ExtraDetails before JavaScript loads", () => {
  it("is disabled, so nothing typed can be silently dropped", () => {
    const html = render();
    expect(html).toMatch(/<fieldset[^>]*disabled/);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain(messages.events.form.extraDetailsLoading);
  });

  it("still shows the saved answers", () => {
    expect(render()).toContain('value="Lemon"');
  });

  it("warns against personal details and health information", () => {
    expect(render()).toContain("health information");
  });
});
