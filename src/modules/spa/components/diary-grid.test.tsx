import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { DiaryAppointment } from "../diary";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));

import { DiaryDay, DiaryKey } from "./diary-grid";

const appointment = (id: string, over: Partial<DiaryAppointment> = {}) =>
  ({
    id,
    starts_at: "2026-12-22T10:00:00Z",
    ends_at: "2026-12-22T11:00:00Z",
    status: "booked",
    source: "local",
    clash: false,
    guest_name: "Sam Example",
    treatment_id: "t1",
    therapist_id: "p1",
    room_id: null,
    unmapped_code: null,
    ...over,
  }) as DiaryAppointment;

const render = async (appointments: DiaryAppointment[]) =>
  renderToStaticMarkup(
    await DiaryDay({
      base: "/app/test/spa",
      appointments,
      by: "therapist",
      therapists: [{ id: "p1", name: "Alex Therapist" }],
      rooms: [],
      treatmentName: new Map([["t1", "Back massage"]]),
      dayStart: "09:00",
      dayEnd: "18:00",
    }),
  );

const chipClass = (html: string, id: string) =>
  html.match(/<a [^>]*>/g)!.find((a) => a.includes(`/appointments/${id}"`))!;

describe("DiaryDay", () => {
  it("heads each column with an h2, the level under the page title", async () => {
    const html = await render([]);
    expect(html).toMatch(/<h2[^>]*>Alex Therapist<\/h2>/);
    expect(html).not.toContain("<h3");
  });

  it("keeps the full diary as it was: no compact settings, no status on a booked one", async () => {
    const html = await render([appointment("a1")]);
    expect(html).toContain("overflow-x-auto");
    expect(html).not.toMatch(/sticky|max-h-|data-now-top|Booked/);
  });

  it.each(["cancelled", "no_show"] as const)(
    "shows a %s booking on the quiet surface, never see-through (contrast)",
    async (status) => {
      const chip = chipClass(await render([appointment("a1", { status })]), "a1");
      // --muted-foreground on --surface-muted is held at 4.5:1 in src/lib/contrast.test.ts.
      expect(chip).toContain("text-muted-foreground");
      expect(chip).toContain("bg-surface-muted");
      expect(chip).not.toContain("opacity-");
    },
  );

  it("strikes through the time of a cancelled booking only", async () => {
    const cancelled = await render([appointment("a1", { status: "cancelled" })]);
    expect(cancelled).toMatch(/class="[^"]*line-through[^"]*">10:00–11:00/);
    expect(cancelled).toContain("Cancelled");
    expect(await render([appointment("a1")])).not.toContain("line-through");
    expect(await render([appointment("a1", { status: "no_show" })])).not.toContain("line-through");
  });
});

describe("DiaryKey", () => {
  it("shows cancelled bookings as they look in the diary", async () => {
    const html = renderToStaticMarkup(await DiaryKey());
    expect(html).toMatch(/bg-surface-muted[^>]*><\/span>Cancelled or no-show/);
  });
});
