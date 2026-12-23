import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "@/messages/en-GB.json";

vi.mock("../actions", () => ({ setBookingStatusAction: async () => ({}) }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (ns: string) => (key: string) =>
    `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], en),
}));
vi.mock("@/components/forms/action-form", () => ({
  ActionForm: ({ children }: { children: React.ReactNode }) => <form>{children}</form>,
}));
vi.mock("@/components/forms/submit-button", () => ({
  SubmitButton: ({ children }: { children: React.ReactNode }) => <button>{children}</button>,
}));

import { BookingStatusButtons } from "./booking-forms";

const show = async (more: { paidOnline?: boolean; request?: boolean }) =>
  renderToStaticMarkup(
    await BookingStatusButtons({
      orgSlug: "o",
      bookingId: "b",
      arrived: 0,
      statuses: ["cancelled"],
      ...more,
    }),
  );

describe("cancelling a booking", () => {
  it("asks who cancelled when a card is behind it", async () => {
    const page = await show({ paidOnline: true });
    expect(page).toContain('value="guest_cancelled"');
    expect(page).toContain("Guest cancelled");
    expect(page).toContain("the guest is refunded in full and no fee can be charged");
  });
  it("does not ask otherwise, nor for a request", async () => {
    expect(await show({})).not.toContain("guest_cancelled");
    expect(await show({ paidOnline: true, request: true })).not.toContain("guest_cancelled");
  });
});
