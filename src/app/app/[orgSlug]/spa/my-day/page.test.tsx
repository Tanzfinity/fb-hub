import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

const appointments = vi.hoisted(() => vi.fn());
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/app-shell/page-header", () => ({ PageHeader: () => null }));
vi.mock("@/components/app-shell/section-tabs", () => ({ SpaTabs: () => null }));
vi.mock("@/components/ui/link", () => ({ default: () => null }));
vi.mock("@/components/ui/list-row", () => ({
  ListRows: ({ children }: { children: React.ReactNode }) => <ul>{children}</ul>,
  ListRow: ({ meta }: { meta: string }) => <li>{meta}</li>,
}));
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: { id: "l1", name: "Hotel" } }),
}));
vi.mock("@/core/tenancy", () => ({
  can: () => true,
  requireModule: () => {},
  getWorkspace: async () => ({
    organisation: { id: "o1", slug: "test" },
    membershipId: "m1",
    user: { aal: "aal2" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/modules/spa/data", () => ({
  londonWindow: () => ({}),
  loadAppointments: appointments,
  loadSetupLists: async () => ({ treatments: [], rooms: [{ id: "r1", name: "Room 1" }] }),
}));

import SpaMyDayPage from "./page";

const row = async (status: string, confirmed: boolean) => {
  const a = {
    id: "a1",
    starts_at: "2026-12-22T10:00:00Z",
    ends_at: "2026-12-22T11:00:00Z",
    status,
    confirmed,
    clash: false,
    guest_name: "Guest A",
    treatment_id: null,
    room_id: "r1",
  };
  appointments.mockResolvedValue({ data: [a], error: null });
  const props = { params: Promise.resolve({ orgSlug: "test" }) };
  const html = renderToStaticMarkup(await SpaMyDayPage(props as never));
  return html.match(/<li>(.*?)<\/li>/)?.[1];
};

it("says when a booked appointment is confirmed, and otherwise shows its own status", async () => {
  expect(await row("booked", true)).toBe("Room 1 · Confirmed");
  expect(await row("booked", false)).toBe("Room 1");
  expect(await row("checked_in", true)).toBe("Room 1 · Checked in");
});
