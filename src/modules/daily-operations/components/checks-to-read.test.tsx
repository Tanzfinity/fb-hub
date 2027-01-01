import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "checklists" }),
}));
const { ChecksToRead } = await import("./checks-to-read");

it("shows every check in words, with nothing to change", async () => {
  const html = renderToStaticMarkup(
    await ChecksToRead({
      checks: [
        {
          id: "1",
          kind: "temperature",
          label: "Bottle fridge",
          required: true,
          min_value: 1,
          max_value: 5,
          unit: "°C",
          guidance: "Use the probe",
        },
        {
          id: "2",
          kind: "text",
          label: "Notes",
          required: false,
          min_value: null,
          max_value: null,
          unit: null,
          guidance: null,
        },
      ],
    }),
  );
  expect(html).toContain("Bottle fridge");
  expect(html).toContain("Temperature · Safe range: 1 to 5 °C · Use the probe");
  expect(html).toContain("Note · optional");
  expect(html).not.toMatch(/<(input|select|textarea|button)/);
});
