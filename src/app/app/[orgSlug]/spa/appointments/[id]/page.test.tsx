import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

const loadAppointment = vi.hoisted(() => vi.fn());
const loadBookingOf = vi.hoisted(() => vi.fn());
const loadSetupLists = vi.hoisted(() => vi.fn());
const loadTherapists = vi.hoisted(() => vi.fn());
const permissions = vi.hoisted(() => new Set<string>());
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next-intl", async (original) => ({
  ...(await original<object>()),
  useTranslations: (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/components/app-shell/page-header", () => ({
  PageHeader: ({ title, description }: { title: string; description?: string }) => (
    <header>
      <h1>{title}</h1>
      {description}
    </header>
  ),
}));
vi.mock("@/components/mfa/mfa-required", () => ({ MfaRequired: () => null }));
vi.mock("@/components/ui/link", () => ({ default: () => null }));
vi.mock("@/core/tenancy", () => ({
  can: (_ws: unknown, key: string) => permissions.has(key),
  requireModule: () => {},
  getWorkspace: async () => ({
    organisation: { id: "o1", slug: "test" },
    user: { aal: "aal2" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/modules/spa/components/booking-forms", () => ({ EraseForm: () => "ERASE" }));
vi.mock("@/modules/spa/components/confirm-button", () => ({
  ConfirmButton: ({ confirmed }: { confirmed: boolean }) => (confirmed ? "UNMARK" : "MARK"),
}));
vi.mock("@/modules/spa/components/consult-panel", () => ({ ConsultPanel: () => "PANEL" }));
vi.mock("@/modules/spa/components/export-button", () => ({ ExportButton: () => "EXPORT" }));
vi.mock("@/modules/spa/components/forms", () => ({
  AssignImportForm: () => "ASSIGN",
  ConsentForm: () => "RECORD_CONSENT",
  MoveForm: () => "MOVE_FORM",
  StatusButtons: () => null,
}));
vi.mock("@/modules/spa/data", () => ({
  loadAppointment,
  loadBookingOf,
  loadSetupLists,
  loadTherapists,
}));

import SpaAppointmentPage from "./page";

const ID = "11111111-1111-4111-8111-111111111111";
const item = {
  appointment: {
    id: ID,
    guest_name: "Guest A",
    starts_at: "2026-12-22T10:00:00Z",
    ends_at: "2026-12-22T11:00:00Z",
    status: "booked",
    source: "manual",
  },
  events: [],
  consents: [],
  consentForm: null,
  questions: [],
  consultStatus: "entered",
  treatment: { id: "t1", name: "Massage", minutes: 60, needs_consultation: true },
  treatmentFailed: false,
  failed: {
    consents: false,
    history: false,
    settings: false,
    consentForm: false,
    questions: false,
    room: false,
    therapist: false,
    names: false,
  },
  room: null,
  therapistName: null,
  consultEnabled: true,
  idleMinutes: 10,
  names: new Map(),
};
const render = async () =>
  renderToStaticMarkup(
    await SpaAppointmentPage({
      params: Promise.resolve({ orgSlug: "test", id: ID }),
      searchParams: Promise.resolve({}),
    }),
  );
const STATUS_FAILED = "Could not load the consultation status.";
const NOT_NEEDED = "This treatment does not need a consultation.";

describe("spa appointment page", () => {
  beforeEach(() => {
    loadAppointment.mockReset();
    loadBookingOf.mockReset().mockResolvedValue({ failed: false, booking: null });
    loadSetupLists.mockReset().mockResolvedValue({ failed: false, rooms: [{ id: "r1" }] });
    loadTherapists.mockReset().mockResolvedValue({ failed: false, therapists: [{ id: "m1" }] });
    permissions.clear();
    permissions.add("spa.consult");
  });

  it("shows the consultation when everything loads", async () => {
    loadAppointment.mockResolvedValue(item);
    const html = await render();
    expect(html).toContain("PANEL");
    expect(html).toContain("ERASE");
    expect(html).not.toContain(STATUS_FAILED);
  });

  it("hides the card when no consultation is needed", async () => {
    loadAppointment.mockResolvedValue({
      ...item,
      consultStatus: "not_needed",
      treatment: { ...item.treatment, needs_consultation: false },
    });
    expect(await render()).not.toContain('id="consultation"');
  });

  it("says the status could not load when the status read fails", async () => {
    for (const needs_consultation of [true, false]) {
      loadAppointment.mockResolvedValue({
        ...item,
        consultStatus: "unknown",
        treatment: { ...item.treatment, needs_consultation },
      });
      const html = await render();
      expect(html).toContain('id="consultation"');
      expect(html).toContain(STATUS_FAILED);
      expect(html).not.toContain(NOT_NEEDED);
      expect(html).not.toContain("ERASE");
    }
  });

  it("keeps the card and says so when the treatment read fails", async () => {
    loadAppointment.mockResolvedValue({
      ...item,
      consultStatus: "unknown",
      treatment: null,
      treatmentFailed: true,
    });
    const html = await render();
    expect(html).toContain('id="consultation"');
    expect(html).toContain(STATUS_FAILED);
    expect(html).toContain("Could not load the treatment.");
    expect(html).not.toContain("Needs a treatment");
    expect(html).not.toContain(NOT_NEEDED);
  });

  const header = (over: object = {}) => ({
    failed: false,
    booking: { id: "b1", ref: "SPA-22222", status: "confirmed", confirmed_at: null, ...over },
  });

  it("reads Booked until the guest confirms, whatever the header's own status is", async () => {
    permissions.add("spa.book");
    loadAppointment.mockResolvedValue(item);
    loadBookingOf.mockResolvedValue(header());
    const before = await render();
    expect(before).toContain(">Booked<");
    expect(before).not.toContain(">Confirmed<");
    expect(before).toMatch(/[^N]MARK/);
    loadBookingOf.mockResolvedValue(header({ confirmed_at: "2026-12-21T09:30:00Z" }));
    const after = await render();
    expect(after).toContain(">Confirmed<");
    expect(after).toContain("Confirmed on");
    expect(after).toContain("UNMARK");
  });

  it("offers no confirm button without spa.book, or once the guest is checked in", async () => {
    loadAppointment.mockResolvedValue(item);
    loadBookingOf.mockResolvedValue(header());
    expect(await render()).not.toContain("MARK");
    permissions.add("spa.book");
    loadAppointment.mockResolvedValue({
      ...item,
      appointment: { ...item.appointment, status: "checked_in" },
    });
    loadBookingOf.mockResolvedValue(
      header({ status: "checked_in", confirmed_at: "2026-12-21T09:30:00Z" }),
    );
    const html = await render();
    expect(html).toContain(">Checked in<");
    expect(html).not.toContain("MARK");
  });

  it("shows no status when the booking could not be read, rather than a wrong one", async () => {
    loadAppointment.mockResolvedValue(item);
    loadBookingOf.mockResolvedValue({ failed: true, booking: null });
    const html = await render();
    expect(html).toContain(messages.spa.loadFailed);
    expect(html).not.toContain(">Booked<");
  });

  it("names the confirm events in the history", async () => {
    const event = { from_value: null, to_value: null, actor_id: null, at: "2026-12-21T09:30:00Z" };
    loadAppointment.mockResolvedValue({
      ...item,
      events: [
        { ...event, id: "e1", kind: "confirmed" },
        { ...event, id: "e2", kind: "unconfirmed" },
      ],
    });
    const html = await render();
    expect(html).toContain("Marked as confirmed");
    expect(html).toContain("Marked as not confirmed");
  });

  it("shows the load error, not Page not found, when the appointment read fails", async () => {
    loadAppointment.mockResolvedValue("failed");
    expect(await render()).toContain("Could not load this appointment.");
  });

  it("is not found when the appointment does not exist", async () => {
    loadAppointment.mockResolvedValue(null);
    await expect(render()).rejects.toThrow("NOT_FOUND");
  });

  const consentForm = { id: "f1", version: 2, title: "Spa consent", body: "" };
  const failing = (key: keyof typeof item.failed) => ({ ...item.failed, [key]: true });

  it("offers to record consent when the record loads and is empty", async () => {
    permissions.add("spa.book");
    loadAppointment.mockResolvedValue({ ...item, consentForm });
    const html = await render();
    expect(html).toContain("Consent not recorded yet.");
    expect(html).toContain("RECORD_CONSENT");
  });

  it("does not say or offer anything about consent when the record fails to load", async () => {
    permissions.add("spa.book");
    loadAppointment.mockResolvedValue({ ...item, consentForm, failed: failing("consents") });
    const html = await render();
    expect(html).toContain("Could not load the consent record.");
    expect(html).not.toContain("Consent not recorded yet.");
    expect(html).not.toContain("RECORD_CONSENT");
  });

  it("does not say there is no consent form when the form fails to load", async () => {
    permissions.add("spa.book");
    loadAppointment.mockResolvedValue({ ...item, failed: failing("consentForm") });
    const html = await render();
    expect(html).toContain("Could not load the consent form.");
    expect(html).not.toContain("Publish a consent form in Spa settings first.");
    expect(html).not.toContain("RECORD_CONSENT");
  });

  it("does not show an empty history when the history fails to load", async () => {
    loadAppointment.mockResolvedValue({ ...item, failed: failing("history") });
    const html = await render();
    expect(html).toContain("Could not load the history.");
    expect(html).not.toMatch(/History<[^>]*>[^<]*<[^>]*>0</);
    expect(html).not.toContain("<ul");
  });

  it("does not say consultations are off when the settings fail to load", async () => {
    loadAppointment.mockResolvedValue({
      ...item,
      consultEnabled: false,
      failed: failing("settings"),
    });
    const html = await render();
    expect(html).toContain("Could not load the consultation settings.");
    expect(html).not.toContain("switched off");
    expect(html).not.toContain("PANEL");
  });

  it("still says consultations are off when the settings load and say so", async () => {
    loadAppointment.mockResolvedValue({ ...item, consultEnabled: false });
    expect(await render()).toContain(messages.spa.appointment.dpiaNotice);
  });

  it("does not open an empty form when the questions fail to load", async () => {
    loadAppointment.mockResolvedValue({ ...item, failed: failing("questions") });
    const html = await render();
    expect(html).toContain("Could not load the consultation questions.");
    expect(html).not.toContain("PANEL");
  });

  const detail = (html: string, label: string) =>
    new RegExp(`<dt[^>]*>${label}</dt><dd[^>]*>(.*?)</dd>`).exec(html)?.[1];

  it("says Not set only when the room and therapist are not set", async () => {
    loadAppointment.mockResolvedValue(item);
    const html = await render();
    expect(detail(html, "Room")).toBe("Not set");
    expect(detail(html, "Therapist")).toBe("Not set");
    expect(detail(html, "Booking")).toBeUndefined();
  });

  it("does not say Not set when the room or therapist fails to load", async () => {
    loadAppointment.mockResolvedValue({ ...item, failed: failing("room") });
    let html = await render();
    expect(detail(html, "Room")).toBe("Could not load");
    expect(detail(html, "Therapist")).toBe("Not set");
    loadAppointment.mockResolvedValue({ ...item, failed: failing("therapist") });
    html = await render();
    expect(detail(html, "Therapist")).toBe("Could not load");
  });

  it("does not hide the booking when its reference fails to load", async () => {
    loadAppointment.mockResolvedValue(item);
    loadBookingOf.mockResolvedValue({ failed: true, booking: null });
    expect(detail(await render(), "Booking")).toBe("Could not load");
  });

  it("says the names did not load instead of leaving a dash or nothing", async () => {
    loadAppointment.mockResolvedValue({
      ...item,
      consents: [{ id: "c1", given: true, recorded_by: "u1", recorded_at: "2026-12-22T10:00:00Z" }],
      events: [
        { id: "e1", kind: "created", to_value: "", actor_id: "u1", at: "2026-12-22T09:00:00Z" },
      ],
      failed: failing("names"),
    });
    const html = await render();
    expect(html).toContain("by name not loaded.");
    expect(html).toContain("· name not loaded");
  });

  it("says the lists did not load instead of hiding the move form", async () => {
    permissions.add("spa.book");
    loadAppointment.mockResolvedValue(item);
    expect(await render()).toContain("MOVE_FORM");
    const failed = messages.spa.loadFailed;
    loadSetupLists.mockResolvedValue({ failed: true, roomsFailed: true, rooms: [] });
    let html = await render();
    expect(html).toContain(failed);
    expect(html).not.toContain("MOVE_FORM");
    // Treatments that fail do not matter here: the rooms are enough.
    loadSetupLists.mockResolvedValue({ failed: true, roomsFailed: false, rooms: [{ id: "r1" }] });
    html = await render();
    expect(html).toContain("MOVE_FORM");
    expect(html).not.toContain(failed);
  });

  it("does not offer an import form with empty lists when the therapists fail to load", async () => {
    permissions.add("spa.book");
    loadAppointment.mockResolvedValue({
      ...item,
      appointment: { ...item.appointment, source: "integration" },
    });
    expect(await render()).toContain("ASSIGN");
    loadTherapists.mockResolvedValue({ failed: true, therapists: [] });
    const html = await render();
    expect(html).toContain(messages.spa.loadFailed);
    expect(html).not.toContain("ASSIGN");
  });
});
