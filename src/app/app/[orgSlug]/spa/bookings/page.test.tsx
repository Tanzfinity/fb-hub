import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

const loadBookingsForDay = vi.hoisted(() => vi.fn());
const loadBooking = vi.hoisted(() => vi.fn());
const loadRequests = vi.hoisted(() => vi.fn());
const permissions = vi.hoisted(() => new Set<string>());
vi.mock("@/components/other-property-line", () => ({ OtherPropertyLine: () => null }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("next-intl", async (original) => ({
  ...(await original<object>()),
  useTranslations: (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/app-shell/page-header", () => ({ PageHeader: () => null }));
vi.mock("@/components/app-shell/section-tabs", () => ({ SpaTabs: () => null }));
vi.mock("@/components/ui/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/core/properties", () => ({
  getCurrentProperty: async () => ({ current: { id: "l1", name: "House" } }),
}));
vi.mock("@/core/tenancy", () => ({
  can: (_ws: unknown, key: string) => permissions.has(key),
  requireModule: () => {},
  getWorkspace: async () => ({ organisation: { id: "o1", slug: "test" } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/modules/spa/components/booking-forms", () => ({
  BOOKING_NEXT: {},
  BookingStatusButtons: ({ name, request }: { name?: string; request?: boolean }) => (
    <i>{`ANSWER ${request ? name : ""}`}</i>
  ),
  EraseForm: () => null,
  MarkPostedButton: () => null,
  RestoreVoucherButton: () => null,
}));
vi.mock("@/modules/spa/components/export-button", () => ({ ExportButton: () => null }));
vi.mock("@/modules/spa/components/confirm-button", () => ({
  ConfirmButton: ({ confirmed, name }: { confirmed: boolean; name?: string }) => (
    <i>{`${confirmed ? "UNMARK" : "MARK"} ${name ?? ""}`}</i>
  ),
}));
vi.mock("@/modules/spa/data", () => ({
  loadBookingsForDay,
  loadBooking,
  loadRequests,
  REQUESTS_SHOWN: 50,
  loadSetupLists: async () => ({ failed: false, rooms: [], treatments: [] }),
  loadTherapists: async () => ({ failed: false, therapists: [] }),
}));

import SpaBookingsPage from "./page";
import SpaBookingPage from "./[ref]/page";

const AT = "2026-12-21T09:30:00Z";
const line = (status: string) => ({
  id: `line-${status}`,
  starts_at: "2026-12-22T10:00:00Z",
  ends_at: "2026-12-22T11:00:00Z",
  status,
  treatment_id: null,
  therapist_id: null,
  room_id: null,
  guest_label: null,
  price_pence: null,
});
const booking = (n: number, status: string, confirmed_at: string | null, lines: string[]) => ({
  id: `b${n}`,
  ref: `SPA-2222${n}`,
  status,
  confirmed_at,
  source: "desk",
  guest_name: `Guest ${n}`,
  party_size: 1,
  total_pence: 0,
  vat_pence: 0,
  payment: "unpaid",
  created_at: AT,
  lines: lines.map(line),
});
const list = async (searchParams: Record<string, string> = {}) =>
  renderToStaticMarkup(
    await SpaBookingsPage({
      params: Promise.resolve({ orgSlug: "test" }),
      searchParams: Promise.resolve(searchParams),
    }),
  );
const detail = async () =>
  renderToStaticMarkup(
    await SpaBookingPage({
      params: Promise.resolve({ orgSlug: "test", ref: "SPA-22222" }),
      searchParams: Promise.resolve({}),
    }),
  );
/** The status pills on the rows, in page order. */
const pills = (html: string) =>
  [...html.matchAll(/data-slot="row-status"[^>]*>([^<]+)</g)].map((m) => m[1]);

beforeEach(() => {
  permissions.clear();
  loadBooking.mockReset();
  loadRequests.mockReset().mockResolvedValue({ failed: false, bookings: [] });
  loadBookingsForDay.mockReset();
  loadBookingsForDay.mockResolvedValue({
    failed: false,
    bookings: [
      booking(2, "confirmed", null, ["booked"]),
      booking(3, "confirmed", AT, ["booked"]),
      booking(4, "checked_in", AT, ["checked_in"]),
      booking(5, "cancelled", AT, ["cancelled"]),
    ],
  });
});

describe("bookings list", () => {
  it("reads Booked, then Confirmed, then Checked in", async () => {
    expect(pills(await list())).toEqual(["Booked", "Confirmed", "Checked in", "Cancelled"]);
  });

  it("offers the confirm button only with spa.book and while an appointment is still booked", async () => {
    expect(await list()).not.toContain("MARK");
    permissions.add("spa.book");
    expect([...(await list()).matchAll(/<i>([^<]+)</g)].map((m) => m[1])).toEqual([
      "MARK Guest 2, SPA-22222",
      "UNMARK Guest 3, SPA-22223",
    ]);
  });

  it("filters by the words shown and ignores any other", async () => {
    await list({ status: "booked" });
    expect(loadBookingsForDay.mock.calls[0][4].status).toBe("booked");
    await list({ status: "nonsense" });
    expect(loadBookingsForDay.mock.calls[1][4].status).toBeUndefined();
  });
});

describe("online requests", () => {
  const request = { ...booking(6, "requested", null, ["booked"]), source: "online" };

  it("are listed first with their day, whichever day is shown", async () => {
    loadRequests.mockResolvedValue({ failed: false, bookings: [request] });
    const html = await list({ date: "2027-03-01" });
    expect(html).toContain("Waiting for your answer");
    expect(html).toContain("22/12/2026 10:00 · Guest 6 · SPA-22226");
    expect(html.indexOf("SPA-22226")).toBeLessThan(html.indexOf("SPA-22222"));
  });

  it("can be accepted or declined only with spa.book", async () => {
    loadRequests.mockResolvedValue({ failed: false, bookings: [request] });
    expect(await list()).not.toContain("ANSWER");
    permissions.add("spa.book");
    expect(await list()).toContain("ANSWER Guest 6, SPA-22226");
  });

  it("show nothing when there are none, and say so when they could not be read", async () => {
    expect(await list()).not.toContain("Waiting for your answer");
    loadRequests.mockResolvedValue({ failed: true, bookings: [] });
    expect(await list()).toContain("could not");
  });

  it("say when the guest cancelled", async () => {
    loadBookingsForDay.mockResolvedValue({
      failed: false,
      bookings: [{ ...booking(5, "cancelled", null, ["cancelled"]), guest_cancelled_at: AT }],
    });
    expect(await list()).toContain("Cancelled by guest");
  });
});

describe("booking page", () => {
  const show = (confirmed_at: string | null) =>
    loadBooking.mockResolvedValue({
      failed: false,
      booking: booking(2, "confirmed", confirmed_at, []),
      contact: null,
      lines: [line("booked"), line("cancelled")],
      packageName: null,
      voucher: null,
      redemptions: [],
    });

  it("uses the same words for the booking and its appointments, with the date confirmed", async () => {
    show(null);
    expect(pills(await detail())).toEqual(["Booked", "Cancelled"]);
    expect(await detail()).not.toContain("Confirmed");
    show(AT);
    expect(pills(await detail())).toEqual(["Confirmed", "Cancelled"]);
    expect(await detail()).toMatch(/Confirmed on<\/dt><dd[^>]*>21\/12\/2026/);
  });

  it("offers the confirm button only with spa.book", async () => {
    show(null);
    expect(await detail()).not.toContain("MARK");
    permissions.add("spa.book");
    expect(await detail()).toContain("<i>MARK");
  });
});
