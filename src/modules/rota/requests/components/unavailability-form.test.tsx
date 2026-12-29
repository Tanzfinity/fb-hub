import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { UnavailabilityForm } from "./unavailability-form";

const h = vi.hoisted(() => ({ replace: vi.fn(), sent: null as null | (() => void) }));
vi.mock("../actions", () => ({ requestUnavailability: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: h.replace }) }));
vi.mock("@/components/forms/action-form", () => ({
  ActionForm: ({ children, onSuccess }: { children: ReactNode; onSuccess: () => void }) => {
    h.sent = onSuccess;
    return <form>{children}</form>;
  },
}));
vi.mock("@/components/forms/submit-button", () => ({ SubmitButton: () => null }));

it("closes after it was sent, like the leave form", () => {
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <UnavailabilityForm
        orgSlug="x"
        today="2026-12-29"
        needsApproval={false}
        closeHref="/app/x/requests"
      />
    </NextIntlClientProvider>,
  );
  h.sent?.();
  expect(h.replace).toHaveBeenCalledWith("/app/x/requests", { scroll: false });
});
