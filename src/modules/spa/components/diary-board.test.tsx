import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { DiaryAppointment } from "../diary";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("../diary-actions", () => ({ moveGroupAction: vi.fn() }));

import { DiaryBoard, type DiaryBoardProps } from "./diary-board";

const DAY = "2026-12-22";
const at = (time: string) => `${DAY}T${time}:00Z`;
const booking = (id: string, over: Partial<DiaryAppointment> = {}): DiaryAppointment => ({
  id,
  starts_at: at("10:00"),
  ends_at: at("11:00"),
  status: "booked",
  source: "manual",
  clash: false,
  guest_name: "Sam Example",
  treatment_id: "t1",
  therapist_id: "p1",
  room_id: "r1",
  unmapped_code: null,
  booking_id: `b-${id}`,
  turnover_minutes: 0,
  confirmed: false,
  ...over,
});
const thermal = (id: string, over: Partial<DiaryAppointment> = {}) =>
  booking(id, {
    therapist_id: null,
    room_id: "th",
    treatment_id: "t2",
    ends_at: at("12:00"),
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

const render = (over: Partial<DiaryBoardProps> = {}) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      <DiaryBoard
        orgSlug="test"
        base="/app/test/spa"
        locationId="loc"
        day={DAY}
        by="therapist"
        appointments={[]}
        blocks={[]}
        therapists={[{ id: "p1", name: "Alex Therapist" }]}
        rooms={[
          { id: "r1", name: "Willow Room", kind: "treatment", capacity: 1 },
          { id: "th", name: "Thermal suite", kind: "thermal", capacity: 8 },
        ]}
        treatments={[treatment("t1", "Back massage", true), treatment("t2", "Thermal", false)]}
        openHours={null}
        closed={false}
        dayStart="09:00"
        dayEnd="18:00"
        can={{ book: true, block: true, manage: true }}
        {...over}
      />
    </NextIntlClientProvider>,
  ).replaceAll("&#x27;", "'");
/** One booking's list item, from its position to its Move button. */
const card = (html: string, id: string) =>
  html.split("<li ").find((li) => li.includes(`data-booking="${id}"`))!;

describe("DiaryBoard", () => {
  it("is finished HTML before any script runs, with an h2 for each column", () => {
    const html = render({ appointments: [booking("a")] });
    expect(html).toMatch(/<h2[^>]*>Alex Therapist<\/h2>/);
    expect(html).toMatch(/<h2[^>]*>Thermal suite<\/h2>/);
    expect(html).toContain("10:00–11:00");
    expect(render({ headingLevel: 3 })).toMatch(/<h3[^>]*>Alex Therapist<\/h3>/);
  });

  it.each([
    ["booked", {}, "Booked", "bg-diary-booked"],
    ["confirmed", { confirmed: true }, "Confirmed", "bg-diary-confirmed"],
    ["checked_in", { status: "checked_in" }, "Checked in", "bg-diary-checked-in"],
    ["completed", { status: "completed" }, "Completed", "border-l-success"],
    ["cancelled", { status: "cancelled" }, "Cancelled", "border-dashed"],
    ["no_show", { status: "no_show" }, "No-show", "border-dashed"],
  ] as const)("shows %s in its colour and in words", (tone, over, word, cls) => {
    const html = card(render({ appointments: [booking("a", over)] }), "a");
    expect(html).toContain(`data-tone="${tone}"`);
    expect(html).toContain(cls);
    // In words for the eye and in the link's name.
    expect(html.split(word)).toHaveLength(3);
    // A solid block on a computer; cancelled and no-show stay flat and dashed.
    const link = /class="([^"]*)"/.exec(html.match(/<a [^>]*>/)![0])![1].split(" ");
    const block = {
      booked: "tone-booked",
      confirmed: "tone-confirmed",
      checked_in: "dept-green",
      completed: "tone-completed",
      cancelled: null,
      no_show: null,
    }[tone];
    if (block) expect(link).toEqual(expect.arrayContaining(["block-3d", "block-3d-inset", block]));
    else expect(link.join(" ")).not.toContain("block-3d");
    // Quieter by colour, never see-through: --muted-foreground on --surface-muted is 4.5:1.
    expect(html.match(/<a [^>]*>/)![0]).not.toMatch(/(^|[ "])opacity-/);
  });

  it("strikes through a cancelled time only", () => {
    const html = (status: DiaryAppointment["status"]) =>
      card(render({ appointments: [booking("a", { status })] }), "a");
    expect(html("cancelled")).toMatch(/line-through[^>]*>10:00–11:00/);
    expect(html("no_show")).not.toContain("line-through");
  });

  it("keeps a clash's red edge and word on top of the status colour, and marks imports", () => {
    const html = card(
      render({ appointments: [booking("a", { clash: true, source: "integration" })] }),
      "a",
    );
    for (const x of [
      "border-diary-booked-clash",
      "block-3d-clash",
      "bg-diary-booked",
      "Clash",
      "Imported",
    ])
      expect(html).toContain(x);
  });

  it("a clash on a booked card has its own red, which shows on the peach in the dark too", () => {
    const edge = (over: Partial<DiaryAppointment>) =>
      card(render({ appointments: [booking("a", { ...over, clash: true })] }), "a");
    expect(edge({})).toContain("border-diary-booked-clash");
    expect(edge({ confirmed: true })).toContain("border-danger");
  });

  it.each([
    ["Booked", "tone-booked", {}],
    ["Confirmed", "tone-confirmed", { confirmed: true }],
    ["Checked in", "dept-green", { status: "checked_in" }],
    ["Completed", "tone-completed", { status: "completed" }],
  ] as const)("a clash on %s keeps both words and both looks", (word, block, over) => {
    // Even at a quarter of an hour, where only one line fits.
    for (const ends_at of [at("11:00"), at("10:15")]) {
      const html = card(
        render({ appointments: [booking("a", { ...over, ends_at, clash: true })] }),
        "a",
      );
      expect(html.match(/<a [^>]*>/)![0]).toContain(`${block} block-3d-clash`);
      const seen = html.slice(html.indexOf('class="block shrink-0'));
      expect(seen).toContain("Clash");
      expect(seen).toContain(word);
    }
  });

  it("shows a group as one card, and separate thermal bookings side by side", () => {
    const html = render({
      appointments: [
        thermal("k1", { guest_name: "Khan", booking_id: "k" }),
        thermal("k2", { guest_name: "Khan", booking_id: "k" }),
        thermal("k3", { guest_name: "Khan", booking_id: "k" }),
        thermal("k4", { guest_name: "Khan", booking_id: "k" }),
        thermal("j1", { guest_name: "Jones" }),
        thermal("l1", { guest_name: "Lee" }),
      ],
    });
    expect(html.match(/data-booking=/g)).toHaveLength(3);
    expect(card(html, "k1")).toContain("Khan, 4 guests");
    expect(html).toContain("width:33.3333");
    // Three bookings side by side and the places used: the column widens.
    expect(html).toContain("min-width:34.5rem");
    expect(html).toContain("6 of 8 places");
    expect(html).toContain("10:00–12:00: 6 of 8 places used");
    expect(html).not.toContain("Not assigned");
  });

  it("keeps its fixed names and times inside the box, never over the phone's bottom bar", () => {
    expect(render()).toMatch(/<div class="[^"]*\bisolate\b[^"]*" role="region"/);
  });

  it("says when a shared room is full", () => {
    const html = render({
      rooms: [{ id: "th", name: "Thermal suite", kind: "thermal", capacity: 2 }],
      appointments: [thermal("a"), thermal("b")],
    });
    expect(html).toMatch(/>Full<\/span>2 of 2 places/);
  });

  it("offers Move for a live booking made here, to people who may book", () => {
    const list = [
      booking("live"),
      booking("done", { status: "completed" }),
      booking("off", { status: "cancelled" }),
      booking("import", { source: "integration" }),
    ];
    const html = render({ appointments: list });
    expect(html.match(/aria-label="Move /g)).toHaveLength(1);
    expect(card(html, "live")).toContain('aria-label="Move Sam Example, 10:00"');
    const reader = render({
      appointments: list,
      can: { book: false, block: false, manage: false },
    });
    expect(reader).not.toMatch(/aria-label="Move |cursor-grab|Drag a booking|spa-book|<button/);
  });

  it("draws blocked time with its reason, as a button only for people who may block", () => {
    const blocks = [
      {
        id: "k1",
        room_id: "th",
        therapist_id: null,
        starts_at: at("14:00"),
        ends_at: at("15:30"),
        reason: "Deep clean",
      },
      {
        id: "k2",
        room_id: "r1",
        therapist_id: null,
        starts_at: at("09:00"),
        ends_at: at("10:00"),
        reason: null,
      },
    ];
    const html = render({ blocks });
    expect(html).toContain('data-block="k1"');
    expect(html).toMatch(/Blocked<\/span>[\s\S]*14:00–15:30[\s\S]*Deep clean/);
    // Willow Room has no column by therapist, so its block is said under the diary.
    expect(html).toContain("Willow Room: 09:00 to 10:00");
    const reader = render({ blocks, can: { book: false, block: false, manage: false } });
    expect(reader).toContain("Deep clean");
    expect(reader).not.toContain("<button");
  });

  it("shows a block past midnight on both days, cut at the edge, with its true times", () => {
    const night = {
      id: "k1",
      room_id: "th",
      therapist_id: null,
      starts_at: at("22:00"),
      ends_at: "2026-12-23T02:00:00Z",
      reason: "Deep clean",
    };
    const box = (html: string) => {
      const li = html.split("<li ").find((x) => x.includes('data-block="k1"'))!;
      return [li, ...[...li.matchAll(/(?:top|height):([\d.]+)/g)].map((m) => Number(m[1]))];
    };
    const [first, top, height] = box(render({ blocks: [night], dayEnd: "24:00" }));
    expect(first).toContain("22:00 to 02:00 next day");
    expect([top, height]).toEqual([13 * 96, 2 * 96]);
    expect(first).toContain("border-b-0");
    expect(first).toContain("<button");
    const day2 = { blocks: [night], day: "2026-12-23", dayStart: "00:00" };
    const [second, top2, height2] = box(render(day2));
    expect(second).toContain("22:00 the day before to 02:00");
    expect([top2, height2]).toEqual([0, 2 * 96]);
    expect(second).toContain("border-t-0");
    expect(second).toContain("<button");
    const [reader] = box(render({ ...day2, can: { book: true, block: false, manage: false } }));
    expect(reader).toContain("22:00 the day before to 02:00");
    expect(reader).not.toContain("<button");
  });

  it("lists blocked time that a booking lies over, where it can still be reached", () => {
    const blocks = [
      {
        id: "k1",
        room_id: null,
        therapist_id: "p1",
        starts_at: at("10:30"),
        ends_at: at("11:30"),
        reason: "Training",
      },
    ];
    const line = "Alex Therapist: 10:30 to 11:30, Training";
    const html = render({ blocks, appointments: [booking("a")] });
    expect(html).toMatch(new RegExp(`Also blocked[\\s\\S]*<button[^>]*>${line}</button>`));
    // In the diary it comes to the front when the keyboard reaches it.
    expect(html).toMatch(/<li class="[^"]*focus-within:z-10[^"]*"[^>]*data-block="k1"/);
    expect(render({ blocks })).not.toContain("Also blocked");
  });

  it("does not move a booking that began the evening before", () => {
    const late = booking("a", { starts_at: "2026-12-21T23:15:00Z", ends_at: at("00:15") });
    const html = render({ appointments: [late], dayStart: "00:00" });
    expect(html).toContain('data-booking="a"');
    expect(html).not.toContain('aria-label="Move ');
  });

  it("marks closed time and says the opening hours", () => {
    const html = render({ openHours: [{ opens: "10:00", closes: "17:00" }] });
    expect(html).toContain("Open 10:00 to 17:00.");
    expect(html.match(/>Closed</g)).toHaveLength(4);
    expect(render({ closed: true })).toContain("Closed all day.");
  });

  it("keeps a booking in an archived room under the room's name, and adds nothing there", () => {
    const rooms = [
      { id: "r1", name: "Willow Room", kind: "treatment" as const, capacity: 1 },
      { id: "r9", name: "Old suite", kind: "thermal" as const, capacity: 8, gone: true },
    ];
    const html = render({ by: "room", rooms, appointments: [booking("a", { room_id: "r9" })] });
    expect(html).toMatch(/<h2[^>]*>Old suite<\/h2>/);
    expect(html).not.toContain("Not assigned");
    expect(html).toContain('aria-label="Book with Willow Room"');
    expect(html).not.toMatch(/aria-label="(Book with|More for) Old suite"/);
    expect(render({ by: "room", rooms })).not.toContain("Old suite");
  });

  it("says every detail in a short booking's link", () => {
    const html = card(render({ appointments: [booking("a", { ends_at: at("10:15") })] }), "a");
    expect(html).toContain(">10:00–10:15, Booked, Sam Example, Back massage, Willow Room</span>");
  });
});
