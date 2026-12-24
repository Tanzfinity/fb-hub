import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("../diary-actions", () => ({
  blockTimeAction: vi.fn(),
  bookManyAction: vi.fn(),
  confirmBookingAction: vi.fn(),
  editBlockAction: vi.fn(),
  unblockTimeAction: vi.fn(),
}));

import type { DiaryBlock } from "../diary";
import { BlockForm, UnblockButton } from "./block-form";
import { ConfirmButton } from "./confirm-button";
import { RowPayment, ThermalForm, type ThermalFormProps } from "./thermal-form";

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
/** Every visible field has a label, and every id is used once. */
function checkLabels(html: string) {
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(ids).size).toBe(ids.length);
  const labelled = new Set([...html.matchAll(/<label[^>]* for="([^"]+)"/g)].map((m) => m[1]));
  const wrapped = html.replace(/<label(?![^>]* for=)[^>]*>.*?<\/label>/g, "");
  for (const [tag] of wrapped.matchAll(/<(?:input|select)\b[^>]*>/g)) {
    if (tag.includes('type="hidden"')) continue;
    const id = tag.match(/ id="([^"]+)"/)?.[1];
    expect(id && labelled.has(id), tag).toBe(true);
  }
}

const rooms = [
  { id: "r1", name: "Thermal View Room", kind: "treatment" as const, capacity: 1 },
  { id: "r2", name: "The Grotto", kind: "thermal" as const, capacity: 8 },
  { id: "r3", name: "Nail bar", kind: "nail_bar" as const, capacity: 1 },
];

describe("BlockForm", () => {
  const form = (over: Partial<React.ComponentProps<typeof BlockForm>> = {}) =>
    render(
      <BlockForm
        orgSlug="test"
        locationId="l1"
        date="2026-12-22"
        rooms={rooms}
        therapists={[{ id: "p1", name: "Ivy" }]}
        {...over}
      />,
    );
  it("offers every room and therapist, labelled, with the choices from the diary filled in", () => {
    const html = form({ prefill: { roomIds: ["r2"], from: "14:00", to: "15:00" } });
    checkLabels(html);
    expect(html.match(/name="rooms"/g)).toHaveLength(3);
    expect(html.match(/name="therapists"/g)).toHaveLength(1);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toContain('value="14:00"');
    expect(html).toContain("no guest names or health details");
  });
  it("builds the quick choices from the kind of room", () => {
    const pressed = (h: string) => [...h.matchAll(/aria-pressed="(\w+)"/g)].map((m) => m[1]);
    // "Thermal View Room" is a treatment room, whatever its name.
    expect(pressed(form({ prefill: { roomIds: ["r1"] } }))).toEqual(["true", "false"]);
    expect(pressed(form({ rooms: [rooms[0]] }))).toHaveLength(1);
    expect(form({ rooms: [rooms[2]] })).not.toContain("aria-pressed");
  });
  it("does not offer Block anyway before the database has refused", () => {
    expect(form()).not.toContain("Block anyway");
    expect(form()).not.toContain('name="force"');
  });
});

const block = (over: Partial<DiaryBlock> = {}): DiaryBlock => ({
  id: "b1",
  room_id: "r2",
  therapist_id: null,
  starts_at: "2026-12-22T22:00:00+00:00",
  ends_at: "2026-12-23T02:00:00+00:00",
  reason: "Deep clean",
  ...over,
});

describe("BlockForm, past midnight", () => {
  const form = (prefill: React.ComponentProps<typeof BlockForm>["prefill"]) =>
    render(
      <BlockForm
        orgSlug="test"
        locationId="l1"
        date="2026-12-22"
        rooms={rooms}
        therapists={[]}
        prefill={prefill}
      />,
    );
  it("names the next day beside its box, and says the whole time in words", () => {
    const plain = form({ from: "14:00", to: "15:00" });
    checkLabels(plain);
    expect(plain).toContain("Ends the next day, Wednesday 23 December");
    expect(plain).not.toContain("Blocked from");
    // Over 24 hours is said before saving, not shown as if it could be blocked.
    const long = form({ from: "14:00", to: "15:00", nextDay: true });
    expect(long).toContain(messages.spa.diaryForms.errors.tooLong);
    expect(long).not.toContain("Blocked from");
    expect(form({ from: "14:00", to: "14:00", nextDay: true })).toContain("Blocked from");
    expect(form({ from: "22:00", to: "02:00", nextDay: true })).toContain(
      "Blocked from Tuesday 22 December at 22:00 until Wednesday 23 December at 02:00.",
    );
    expect(form({ from: "22:00", to: "00:00" })).toContain("until Wednesday 23 December at 00:00.");
  });
  it("says at once that an earlier end needs the box", () => {
    expect(form({ from: "22:00", to: "02:00" })).toContain(
      "The end must be after the start. If it ends after midnight, tick “Ends the next day”.",
    );
  });
});

describe("BlockForm, changing a block", () => {
  const form = (edit: DiaryBlock, date = "2026-12-22") =>
    render(
      <BlockForm
        orgSlug="test"
        locationId="l1"
        date={date}
        rooms={rooms}
        therapists={[{ id: "p1", name: "Ivy" }]}
        edit={edit}
      />,
    );
  const input = (html: string, name: string) =>
    html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0] ?? "";
  it("fills in the block as it is, whichever day it was opened from", () => {
    for (const date of ["2026-12-22", "2026-12-23"]) {
      const html = form(block(), date);
      checkLabels(html);
      expect(input(html, "date")).toContain('value="2026-12-22"');
      expect(input(html, "from")).toContain('value="22:00"');
      expect(input(html, "to")).toContain('value="02:00"');
      expect(input(html, "nextDay")).toContain("checked");
      expect(input(html, "reason")).toContain('value="Deep clean"');
      expect(html).toContain("Save changes");
    }
    expect(input(form(block({ ends_at: "2026-12-23T00:00:00+00:00" })), "nextDay")).not.toContain(
      "checked",
    );
  });
  it("offers one room or therapist, and sends the block as it was seen", () => {
    const html = form(block({ room_id: null, therapist_id: "p1" }));
    expect(html.match(/name="target"/g)).toHaveLength(4);
    expect(html).not.toMatch(/name="(rooms|therapists)"|aria-pressed/);
    expect(
      html.match(
        /<input[^>]*checked=""[^>]*value="therapist:p1"|<input[^>]*value="therapist:p1"[^>]*checked=""/,
      ),
    ).not.toBeNull();
    const seen = JSON.parse(
      input(html, "seen")
        .match(/value="([^"]*)"/)![1]
        .replaceAll("&quot;", '"'),
    );
    expect(seen).toEqual({
      startsAt: "2026-12-22T22:00:00+00:00",
      endsAt: "2026-12-23T02:00:00+00:00",
      roomId: null,
      therapistId: "p1",
      reason: "Deep clean",
    });
  });
});

describe("UnblockButton", () => {
  it("asks before it removes anything", () => {
    const html = render(
      <UnblockButton orgSlug="test" block={block()} label="Sauna, 14:00 to 15:00" />,
    );
    expect(html).toContain('aria-label="Remove block: Sauna, 14:00 to 15:00"');
    expect(html).not.toContain("<form");
  });
});

describe("ThermalForm", () => {
  const session = {
    id: "t1",
    name: "Thermal session",
    minutes: 60,
    needsTherapist: false,
    roomKinds: ["thermal"],
  };
  const massage = { ...session, id: "t2", name: "Massage", needsTherapist: true, roomKinds: [] };
  const form = (over: Partial<ThermalFormProps> = {}) =>
    render(
      <ThermalForm
        orgSlug="test"
        locationId="l1"
        date="2026-12-22"
        treatments={[session, massage]}
        rooms={rooms}
        canManage={false}
        {...over}
      />,
    );
  it("offers only sessions without a therapist, in rooms of the right kind", () => {
    const html = form();
    checkLabels(html);
    expect(html).toContain("Thermal session (60 min)");
    expect(html).not.toContain("Massage");
    expect(html).toContain("The Grotto (8 places)");
    expect(html).not.toContain("Thermal View Room");
    expect(html).toContain("1 guest so far. The room has 8 places");
  });
  it("asks how each booking will be paid, as for a single booking, and starts at not paid", () => {
    const html = form();
    const select = html.match(/<select[^>]*name="payment"[^>]*>.*?<\/select>/)?.[0] ?? "";
    expect(
      [...select.matchAll(/<option value="([^"]+)"([^>]*)>([^<]+)/g)].map((m) => m.slice(1)),
    ).toEqual([
      ["unpaid", ' selected=""', "Not paid yet"],
      ["desk", "", "Paid at the desk"],
      ["room_charge", "", "Charge to room"],
    ]);
    expect(html).toContain("How the guest will pay");
    expect(html).toContain("no card is taken here");
  });
  it("needs the room or stay when the booking is charged to the room", () => {
    const row = (payment: "unpaid" | "desk" | "room_charge") =>
      render(<RowPayment id={(f) => f} payment={payment} stay="" onChange={() => {}} />);
    const stay = (html: string) => html.match(/<input[^>]*name="stayRef"[^>]*>/)?.[0];
    expect(stay(row("room_charge"))).toContain("required");
    expect(row("room_charge")).toContain("Needed to charge the room.");
    expect(row("room_charge")).not.toContain("optional");
    for (const other of ["unpaid", "desk"] as const) {
      expect(stay(row(other))).not.toContain("required");
      expect(row(other)).toContain("optional");
    }
  });
  it("says a room takes one guest, and links to set-up only for those who may change it", () => {
    const one = [{ ...rooms[1], capacity: 1 }];
    expect(form({ rooms: one })).toContain("The Grotto takes one guest at a time");
    expect(form({ rooms: one })).not.toContain("/spa/setup");
    expect(form({ rooms: one, canManage: true })).toContain(
      "/app/test/spa/setup?tab=rooms#spa-rooms",
    );
    expect(form()).not.toContain("takes one guest at a time");
  });
  it("says what is missing when there is no session or room", () => {
    expect(form({ treatments: [massage] })).toContain("no sessions that can be booked without");
    expect(form({ treatments: [massage], canManage: true })).toContain("/app/test/spa/treatments");
    expect(form({ rooms: [] })).toContain("There are no rooms here yet");
  });
});

describe("ConfirmButton", () => {
  it("offers the change that is not made yet, and names the booking", () => {
    const html = (confirmed: boolean, name?: string) =>
      render(<ConfirmButton orgSlug="test" bookingId="b1" confirmed={confirmed} name={name} />);
    expect(html(false)).toMatch(/name="confirmed" value="1"/);
    expect(html(false)).toContain("Mark as confirmed");
    expect(html(true)).toMatch(/name="confirmed" value="0"/);
    expect(html(true, "Ada, SPA-22222")).toContain(
      'aria-label="Mark as not confirmed: Ada, SPA-22222"',
    );
  });
});
