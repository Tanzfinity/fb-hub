import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/push/sign-out-form", () => ({
  SignOutForm: ({ children }: { children: React.ReactNode }) => <form>{children}</form>,
}));

import { DemoBanner } from "./demo-banner";

describe("DemoBanner", () => {
  it.each([
    [null, "Demo account"],
    ["2026-12-22T18:00:00Z", "You&#x27;re in the demo"],
  ])("is a landmark named by its own heading words (expires: %s)", async (expiresAt, name) => {
    const html = renderToStaticMarkup(await DemoBanner({ expiresAt }));
    const id = html.match(/^<section [^>]*aria-labelledby="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toMatch(new RegExp(`<span id="${id}"[^>]*>${name}</span>`));
    expect(html).toContain("data-demo-banner");
  });

  it("says how long a business's own demo lasts, and offers no way out but the usual one", async () => {
    const own = renderToStaticMarkup(
      await DemoBanner({ expiresAt: "2030-01-16T00:00:00Z", kind: "own" }),
    );
    expect(own).toContain("This is your demo");
    expect(own).toMatch(/days left, until the end of 15\/01\/2030/);
    expect(own).not.toContain("Exit demo");
    const sample = renderToStaticMarkup(
      await DemoBanner({ expiresAt: "2030-01-16T00:00:00Z", kind: "sample" }),
    );
    expect(sample).toContain("trying a sample business");
    expect(sample).toContain("Exit demo");
  });
});
