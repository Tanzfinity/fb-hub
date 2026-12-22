import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

const loadAppointment = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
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
  can: (_ws: unknown, key: string) => key === "spa.consult",
  requireModule: () => {},
  getWorkspace: async () => ({
    organisation: { id: "o1", slug: "test" },
    user: { aal: "aal2" },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/modules/spa/components/booking-forms", () => ({ EraseForm: () => "ERASE" }));
vi.mock("@/modules/spa/components/consult-panel", () => ({ ConsultPanel: () => "PANEL" }));
vi.mock("@/modules/spa/components/export-button", () => ({ ExportButton: () => "EXPORT" }));
vi.mock("@/modules/spa/components/forms", () => ({
  AssignImportForm: () => null,
  ConsentForm: () => null,
  MoveForm: () => null,
  StatusButtons: () => null,
}));
vi.mock("@/modules/spa/data", () => ({
  loadAppointment,
  loadBookingRef: async () => null,
  loadSetupLists: async () => null,
  loadTherapists: async () => null,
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
  beforeEach(() => loadAppointment.mockReset());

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

  it("shows the load error, not Page not found, when the appointment read fails", async () => {
    loadAppointment.mockResolvedValue("failed");
    expect(await render()).toContain("Could not load this appointment.");
  });

  it("is not found when the appointment does not exist", async () => {
    loadAppointment.mockResolvedValue(null);
    await expect(render()).rejects.toThrow("NOT_FOUND");
  });
});
