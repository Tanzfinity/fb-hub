import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "auth" }),
}));
const { BrandPanel } = await import("./brand-panel");

it("gives two facts and never says where data is stored (owner, 25/12/2026)", async () => {
  const html = renderToStaticMarkup(await BrandPanel());
  expect(html.match(/<li/g)).toHaveLength(2);
  expect(html).toContain("Two-step sign-in");
  expect(html).toContain("Access set by role");
  expect(html).not.toMatch(/London|stored in/i);
});
