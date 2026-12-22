import { prerender } from "react-dom/static";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@/core/tenancy";
import messages from "@/messages/en-GB.json";
import type { SpaDay, SpaDayAppointment } from "../dept-day";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("../diary-actions", () => ({ moveGroupAction: vi.fn() }));
vi.mock("@/core/time", async (real) => ({
  ...(await real<typeof import("@/core/time")>()),
  nowMs: () => Date.parse("2026-12-22T12:20:00Z"),
}));
const load = vi.hoisted(() => vi.fn());
vi.mock("../dept-day", async (real) => ({
  ...(await real<typeof import("../dept-day")>()),
  loadSpaDay: load,
}));

import { TodayDiaryPanel, TodayDiarySkeleton } from "./today-diary-panel";

const DAY = "2026-12-22";
const appt = (
  id: string,
  from: string,
  to: string,
  over: Partial<SpaDayAppointment> = {},
): SpaDayAppointment => ({
  id,
  starts_at: `${DAY}T${from}:00Z`,
  ends_at: `${DAY}T${to}:00Z`,
  status: "booked",
  source: "manual",
  clash: false,
  therapist_id: "p1",
  room_id: "r1",
  treatment_id: "t1",
  unmapped_code: null,
  guest_name: `Guest ${id}`,
  booking_id: id,
  turnover_minutes: 0,
  confirmed: false,
  needsTherapist: true,
  bookingId: id,
  turnoverMinutes: 0,
  therapistName: "Alex",
  treatmentName: "Massage",
  roomName: "Room 1",
  ...over,
});
const treatment = (id: string, name: string, needsTherapist: boolean) => ({
  id,
  name,
  needsTherapist,
  minutes: 60,
  roomKinds: [],
  archived: false,
});
const shift = (id: string, draft = false) => ({
  id: `s-${id}`,
  therapistId: id,
  startsAt: `${DAY}T09:00:00Z`,
  endsAt: `${DAY}T17:00:00Z`,
  breakMinutes: 0,
  breakStart: null,
  draft,
});
const ws = {
  organisation: { id: "org", slug: "oak" },
  permissions: new Set(["spa.view", "spa.book"]),
} as unknown as Workspace;

async function render(node: React.ReactNode) {
  const { prelude } = await prerender(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
  return (await new Response(prelude).text()).replaceAll("<!-- -->", "").replaceAll("&#x27;", "'");
}
const element = <TodayDiaryPanel ws={ws} dept={{ id: "d", name: "Spa" }} locationId="loc" />;
const panel = (over: Partial<SpaDay> = {}) => {
  load.mockResolvedValue({
    data: {
      day: DAY,
      appointments: [],
      therapists: [
        { id: "p1", name: "Alex" },
        { id: "p2", name: "Bea" },
        { id: "p3", name: "Cat" },
      ],
      shifts: [shift("p1"), shift("p2")],
      onLeave: new Set(),
      closed: false,
      openHours: null,
      blocks: [],
      rooms: [
        { id: "r1", name: "Room 1", kind: "treatment", capacity: 1 },
        { id: "th", name: "Thermal suite", kind: "thermal", capacity: 8 },
      ],
      treatments: [
        treatment("t1", "Massage", true),
        treatment("session", "Thermal session", false),
      ],
      ...over,
    } satisfies SpaDay,
    error: null,
  });
  return render(element);
};
/** The phone calendar, the desktop calendar and the list, cut out of the panel's HTML. */
const parts = (html: string) => {
  const desktop = html.indexOf('<div class="hidden md:block">');
  const list = html.indexOf('<div hidden="">');
  return {
    phone: html.slice(html.indexOf("md:hidden"), desktop),
    desktop: html.slice(desktop, list),
    list: html.slice(list),
  };
};

beforeEach(() => load.mockReset());

describe("TodayDiaryPanel", () => {
  it("shows time, treatment, room, guest and status in words, by therapist", async () => {
    const { desktop } = parts(await panel({ appointments: [appt("a", "13:00", "14:00")] }));
    expect(desktop).toMatch(/<h3[^>]*>Alex<\/h3>/);
    for (const words of ["13:00–14:00", "Booked", "Massage", "Room 1", "Guest a"])
      expect(desktop).toContain(words);
  });

  it("puts h3 column headings under one h2", async () => {
    const html = await panel({ appointments: [appt("a", "13:00", "14:00")] });
    expect(html.match(/<h2/g)).toHaveLength(1);
  });

  it("starts an hour before now on phones, with a link to the earlier ones", async () => {
    const { phone, desktop } = parts(
      await panel({ appointments: [appt("old", "09:00", "10:00"), appt("new", "13:00", "14:00")] }),
    );
    expect(phone).toContain("Earlier today (1)");
    expect(phone).toContain("/spa/diary?date=2026-12-22");
    expect(phone).not.toContain("Guest old");
    expect(phone).toContain("11:00</span>");
    expect(phone).not.toContain("10:00</span>");
    expect(desktop).toContain("Guest old");
  });

  it("marks now on both calendars, for the whole day to open near it", async () => {
    const { phone, desktop } = parts(await panel({ appointments: [appt("a", "13:00", "14:00")] }));
    // 1.6 px a minute: 12:20 is 80 minutes after 11:00 and 260 after 08:00.
    expect(phone).toContain('data-now-top="128"');
    expect(desktop).toContain('data-now-top="416"');
    expect(desktop).toContain('data-hour-height="96"');
  });

  it("keeps the therapist on shift with no bookings, and names who is not on", async () => {
    const html = await panel({ appointments: [appt("a", "13:00", "14:00")] });
    expect(html).toMatch(/<h3[^>]*>Bea<\/h3>/);
    expect(html).not.toMatch(/<h3[^>]*>Cat<\/h3>/);
    expect(html).toContain("No shift on the rota and no appointments: Cat.");
  });

  it("gives an unassigned booking its own column and says so above", async () => {
    const html = await panel({
      appointments: [appt("a", "13:00", "14:00", { therapist_id: null, therapistName: null })],
    });
    expect(html).toMatch(/<h3[^>]*>Not assigned<\/h3>/);
    expect(html).toContain("1 appointment has no therapist yet");
  });

  it("shows a thermal session in the thermal suite's column, not as missing a therapist", async () => {
    const html = await panel({
      appointments: [
        appt("a", "13:00", "15:00", {
          therapist_id: null,
          therapistName: null,
          treatment_id: "session",
          treatmentName: "Thermal session",
          room_id: "th",
          roomName: "Thermal suite",
          needsTherapist: false,
        }),
      ],
    });
    expect(html).toMatch(/<h3[^>]*>Thermal suite<\/h3>/);
    expect(html).toContain("1 of 8 places");
    expect(html).not.toContain("Not assigned");
    expect(html).not.toContain("no therapist yet");
    expect(html).not.toContain("No therapist");
  });

  it("names an archived room that still holds a thermal session", async () => {
    const html = await panel({
      appointments: [
        appt("a", "13:00", "15:00", {
          therapist_id: null,
          therapistName: null,
          treatment_id: "session",
          room_id: "old",
          roomName: "Old suite",
          needsTherapist: false,
        }),
      ],
    });
    expect(html).toMatch(/<h3[^>]*>Old suite<\/h3>/);
    expect(html).not.toContain("Not assigned");
  });

  it("gives the list the same status words and colours as the calendar", async () => {
    const { list, desktop } = parts(
      await panel({
        appointments: [
          appt("a", "13:00", "14:00", { confirmed: true }),
          appt("b", "15:00", "16:00", { status: "checked_in" }),
        ],
      }),
    );
    for (const part of [list, desktop])
      for (const words of [
        "Confirmed",
        "Checked in",
        'data-tone="confirmed"',
        "bg-diary-confirmed",
      ])
        expect(part).toContain(words);
  });

  it("keeps cancelled bookings out of the calendar and the list, in their own section", async () => {
    const html = await panel({
      appointments: [
        appt("on", "13:00", "14:00"),
        appt("off", "13:00", "14:00", { status: "cancelled" }),
      ],
    });
    const { desktop, phone } = parts(html);
    expect(desktop + phone).not.toContain("Guest off");
    expect(html.indexOf("Guest off")).toBeGreaterThan(
      html.indexOf("Cancelled or no-show today (1)"),
    );
    expect(html).toContain("1 appointment today");
  });

  it("sets clashing bookings side by side", async () => {
    const { desktop } = parts(
      await panel({
        appointments: [
          appt("a", "13:00", "14:00", { clash: true }),
          appt("b", "13:30", "14:30", { clash: true }),
        ],
      }),
    );
    expect(desktop).toContain("left:0%;width:50%");
    expect(desktop).toContain("left:50%;width:50%");
    expect(desktop).toContain("Clash");
  });

  it("says unpublished shifts and leave in words, and never invents a missing shift", async () => {
    const html = await panel({
      shifts: [shift("p1", true), shift("p2")],
      onLeave: new Set(["p2"]),
    });
    expect(html).toContain("Shift not published yet");
    expect(html).toContain("On leave");
    const noRota = await panel({ shifts: null });
    expect(noRota).toContain("The rota is not shown to you");
    expect(noRota).not.toContain("No shift");
  });

  it("says when a name could not be read", async () => {
    const html = await panel({
      appointments: [appt("a", "13:00", "14:00", { roomName: null, treatmentName: null })],
      rooms: [],
      treatments: [],
      therapists: [{ id: "p1", name: null }],
    });
    for (const w of [
      "Room name not available",
      "Treatment name not available",
      "Name not available",
    ])
      expect(html).toContain(w);
  });

  it("says a failed read is a failure, with Try again, and never an empty diary", async () => {
    load.mockResolvedValue({ data: null, error: "failed" });
    const html = await render(element);
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/<a href=""[^>]*>Try again<\/a>/);
    expect(html).not.toContain("No appointments");
  });

  it("shows the closed note, an empty state and nothing when hidden", async () => {
    expect(await panel({ closed: true })).toContain("The spa is closed today.");
    expect(await panel({ therapists: [], shifts: [], rooms: [] })).toContain(
      "No appointments today",
    );
    load.mockResolvedValue({ data: null, error: "hidden" });
    expect(await render(element)).toBe("");
  });

  it("has a skeleton hidden from screen readers", async () => {
    expect(await render(<TodayDiarySkeleton />)).toContain('aria-hidden="true"');
  });
});

describe("short bookings", () => {
  it("keeps back-to-back 15-minute bookings in one column, 24 px each", async () => {
    const { desktop } = parts(
      await panel({
        appointments: [
          appt("a", "13:00", "13:15"),
          appt("b", "13:15", "13:30"),
          appt("c", "13:30", "14:00"),
        ],
      }),
    );
    // The whole item is the drag target, so it is never under 24 px either.
    expect(desktop.match(/<li [^>]*height:24px/g)).toHaveLength(2);
    expect(desktop).toMatch(/<li [^>]*height:48px/);
    expect(desktop).not.toContain("width:50%");
  });

  it("keeps every detail in a short booking's link, and never cuts a word with an ellipsis", async () => {
    const { desktop } = parts(
      await panel({ appointments: [appt("a", "13:00", "13:15"), appt("b", "13:15", "14:15")] }),
    );
    const link = desktop.match(/<a [^>]*appointments\/a"[\s\S]*?<\/a>/)![0];
    for (const words of ["13:00–13:15", "Massage", "Booked", "Room 1", "Guest a"])
      expect(link).toContain(words);
    expect(link).not.toContain("truncate");
  });
});
