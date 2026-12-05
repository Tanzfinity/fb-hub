import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("./actions", () => ({ createOrganisation: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }));

describe("onboarding form", () => {
  it("asks the owner to agree to the terms, with links to each document", async () => {
    const { OnboardingForm } = await import("./onboarding-form");
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en-GB" messages={messages}>
        <OnboardingForm />
      </NextIntlClientProvider>,
    );
    expect(html).toContain('name="acceptTerms"');
    expect(html).toMatch(/<label for="acceptTerms"[^>]*>I agree to the/);
    for (const href of [
      "/legal/terms-of-service",
      "/legal/data-processing-agreement",
      "/legal/acceptable-use-policy",
      "/legal/privacy-notice",
    ]) {
      expect(html).toContain(`href="${href}"`);
    }
  });
});
