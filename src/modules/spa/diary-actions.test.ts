import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

// The real runAction, with a fake workspace and database.
const state = vi.hoisted(() => ({
  permissions: new Set<string>(),
  modules: new Set<string>(),
  rpc: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: state.revalidatePath }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as never }),
}));
vi.mock("@/core/tenancy", async () => {
  const { ForbiddenError } = await import("@/core/permissions");
  return {
    getWorkspace: async () => ({
      organisation: { id: "org-1", slug: "acme" },
      enabledModules: state.modules,
    }),
    requirePermission: (_ws: unknown, p: string) => {
      if (!state.permissions.has(p)) throw new ForbiddenError(p as never);
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: state.rpc }),
}));

const {
  blockTimeAction,
  bookManyAction,
  confirmBookingAction,
  editBlockAction,
  moveGroupAction,
  unblockTimeAction,
} = await import("./diary-actions");
const { exportBookingAction } = await import("./actions");

const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
function form(fields: Record<string, string>) {
  const fd = new FormData();
  fd.set("orgSlug", "acme");
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const block = { locationId: id(1), rooms: id(2), date: "2026-12-22", from: "14:00", to: "15:00" };
const seen = {
  startsAt: "2026-12-22T14:00:00+00:00",
  endsAt: "2026-12-22T15:00:00+00:00",
  roomId: id(2),
  therapistId: null,
  reason: "Deep clean",
};
const seenRow = {
  starts_at: seen.startsAt,
  ends_at: seen.endsAt,
  room_id: id(2),
  therapist_id: null,
  reason: "Deep clean",
};
const edit = {
  blockId: id(9),
  seen: JSON.stringify(seen),
  target: `therapist:${id(4)}`,
  date: "2026-12-22",
  from: "22:00",
  to: "02:00",
  nextDay: "1",
};
const many = {
  locationId: id(1),
  treatmentId: id(2),
  roomId: id(3),
  date: "2026-12-22",
  start: "10:00",
  guestName: "Ada",
  guests: "2",
  payment: "unpaid",
  stayRef: "",
};
const move = {
  orgSlug: "acme",
  appointmentId: id(1),
  therapistId: null,
  roomId: id(2),
  startsAt: "2026-12-22T10:00:00Z",
  seen: [{ id: id(1), startsAt: "2026-12-22T09:00:00+00:00", therapistId: null, roomId: id(2) }],
};

const ACTIONS = [
  {
    name: "confirmBookingAction",
    needs: "spa.book",
    run: () => confirmBookingAction({}, form({ bookingId: id(1), confirmed: "1" })),
    bad: () => confirmBookingAction({}, form({ bookingId: id(1), confirmed: "yes" })),
    data: null,
    call: ["spa_confirm_booking", { p_org: "org-1", p_booking: id(1), p_confirmed: true }],
  },
  {
    name: "moveGroupAction",
    needs: "spa.book",
    run: () => moveGroupAction(move),
    bad: () => moveGroupAction({ ...move, startsAt: "10:00" }),
    data: 2,
    call: [
      "spa_move_group",
      {
        p_org: "org-1",
        p_appointment: id(1),
        p_therapist: null,
        p_room: id(2),
        p_starts_at: "2026-12-22T10:00:00Z",
        p_seen: [
          {
            id: id(1),
            starts_at: "2026-12-22T09:00:00+00:00",
            therapist_id: null,
            room_id: id(2),
          },
        ],
      },
    ],
  },
  {
    name: "blockTimeAction",
    needs: "spa.block",
    run: () => blockTimeAction({}, form(block)),
    bad: () => blockTimeAction({}, form({ ...block, rooms: "x" })),
    data: [id(9)],
    call: [
      "spa_block_time",
      {
        p_org: "org-1",
        p_location: id(1),
        p_rooms: [id(2)],
        p_therapists: [],
        p_starts_at: "2026-12-22T14:00:00.000Z",
        p_ends_at: "2026-12-22T15:00:00.000Z",
        p_reason: null,
        p_force: false,
      },
    ],
  },
  {
    name: "editBlockAction",
    needs: "spa.block",
    run: () => editBlockAction({}, form(edit)),
    bad: () => editBlockAction({}, form({ ...edit, seen: "" })),
    data: null,
    call: [
      "spa_edit_block",
      {
        p_org: "org-1",
        p_block: id(9),
        p_room: null,
        p_therapist: id(4),
        p_starts_at: "2026-12-22T22:00:00.000Z",
        p_ends_at: "2026-12-23T02:00:00.000Z",
        p_reason: null,
        p_force: false,
        p_seen: seenRow,
      },
    ],
  },
  {
    name: "unblockTimeAction",
    needs: "spa.block",
    run: () => unblockTimeAction({}, form({ blockId: id(1) })),
    bad: () => unblockTimeAction({}, form({ blockId: "x" })),
    data: null,
    call: ["spa_unblock_time", { p_org: "org-1", p_block: id(1) }],
  },
  {
    name: "bookManyAction",
    needs: "spa.book",
    run: () => bookManyAction({}, form(many)),
    bad: () => bookManyAction({}, form({ ...many, locationId: "x" })),
    data: [{ booking_id: id(8), ref: "SPA-22222" }],
    call: [
      "spa_book_many",
      {
        p_org: "org-1",
        p_location: id(1),
        p_treatment: id(2),
        p_room: id(3),
        p_starts_at: "2026-12-22T10:00:00.000Z",
        p_bookings: [{ guest_name: "Ada", guests: 2, guest_stay_ref: null, payment: "unpaid" }],
      },
    ],
  },
] as const;

beforeEach(() => {
  state.permissions = new Set(["spa.book", "spa.block"]);
  state.modules = new Set(["spa"]);
  state.rpc.mockReset();
  state.revalidatePath.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe.each(ACTIONS)("$name", ({ needs, run, bad, data, call }) => {
  it("calls its one database function and refreshes the whole workspace", async () => {
    state.rpc.mockResolvedValue({ data, error: null });
    expect(await run()).toMatchObject({ status: "success" });
    expect(state.rpc.mock.calls).toEqual([call]);
    expect(state.revalidatePath).toHaveBeenCalledWith("/app/acme", "layout");
  });

  it("is refused without its permission, before the database", async () => {
    state.permissions.delete(needs);
    expect(await run()).toMatchObject({ status: "error", message: messages.actions.forbidden });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is refused when the spa module is off", async () => {
    state.modules = new Set();
    expect(await run()).toMatchObject({ status: "error", message: messages.actions.moduleOff });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("is refused for bad input", async () => {
    expect(await bad()).toMatchObject({ status: "error", message: messages.actions.invalid });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("shows the database's own refusal", async () => {
    for (const code of ["22023", "23P01", "55000", "P0002"]) {
      state.rpc.mockResolvedValue({
        data: null,
        error: { code, message: "That time is blocked in the diary." },
      });
      expect(await run()).toMatchObject({
        status: "error",
        message: "That time is blocked in the diary.",
      });
    }
  });

  it("hides any other database error", async () => {
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "XX000", message: "relation private.x does not exist" },
    });
    expect(await run()).toMatchObject({ status: "error", message: messages.actions.generic });
    state.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "secret" } });
    // Someone else removed the block first: that is what was wanted, so not an error.
    expect(await run()).toMatchObject(
      call[0] === "spa_unblock_time"
        ? { status: "success", message: messages.spa.diaryForms.unblock.gone }
        : call[0] === "spa_edit_block"
          ? { status: "error", message: messages.spa.diaryForms.edit.gone, data: { stale: true } }
          : { status: "error", message: messages.actions.forbidden },
    );
  });
});

describe("details", () => {
  const OVERLAP = "There are 2 bookings in that time. Move them first, or block anyway.";

  it("says when bookings are in the way, and forces only when asked to", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: OVERLAP } });
    expect(await blockTimeAction({}, form(block))).toMatchObject({
      status: "error",
      message: OVERLAP,
      data: { overlap: true },
    });
    state.rpc.mockResolvedValue({ data: [id(9)], error: null });
    expect(await blockTimeAction({}, form({ ...block, force: "1" }))).toMatchObject({
      status: "success",
    });
    expect(state.rpc.mock.calls.map((c) => c[1].p_force)).toEqual([false, true]);
  });

  it("asks the same before a changed block covers bookings", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: OVERLAP } });
    expect(await editBlockAction({}, form(edit))).toMatchObject({
      status: "error",
      message: OVERLAP,
      data: { overlap: true },
    });
    state.rpc.mockResolvedValue({ data: null, error: null });
    expect(await editBlockAction({}, form({ ...edit, force: "1" }))).toMatchObject({
      status: "success",
      message: "Blocked time changed.",
    });
    expect(state.rpc.mock.calls.map((c) => c[1].p_force)).toEqual([false, true]);
  });

  it("changes or removes nothing when a colleague has changed the block since", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "SP409", message: "x" } });
    const told = { status: "error", message: messages.spa.diaryForms.edit.stale };
    expect(await editBlockAction({}, form(edit))).toMatchObject({ ...told, data: { stale: true } });
    expect(await unblockTimeAction({}, form({ blockId: id(9), seen: edit.seen }))).toMatchObject({
      ...told,
      data: { stale: true },
    });
    expect(state.rpc.mock.calls[1]).toEqual([
      "spa_unblock_time",
      { p_org: "org-1", p_block: id(9), p_seen: seenRow },
    ]);
  });

  it("says one booking in the singular", async () => {
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: OVERLAP.replace("2", "1") },
    });
    expect((await blockTimeAction({}, form(block))).message).toBe(
      "There is 1 booking in that time. Move it first, or block anyway.",
    );
  });

  it("takes a move that changed nothing as done", async () => {
    state.rpc.mockResolvedValue({ data: 0, error: null });
    expect(await moveGroupAction(move)).toMatchObject({
      status: "success",
      message: "Nothing changed.",
      data: { moved: 0 },
    });
  });

  it("does not move a booking without saying where it was", async () => {
    for (const seen of [undefined, [], [{ id: id(1) }]])
      expect(await moveGroupAction({ ...move, seen } as never)).toMatchObject({ status: "error" });
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("passes on that a colleague has moved it since", async () => {
    const message = "Somebody else has moved this booking since you opened the diary.";
    state.rpc.mockResolvedValue({ data: null, error: { code: "SP409", message } });
    expect(await moveGroupAction(move)).toMatchObject({ status: "error", message });
  });

  it("does not offer Block anyway for any other refusal", async () => {
    state.rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "Too long." } });
    expect((await blockTimeAction({}, form(block))).data).toBeUndefined();
  });

  it("names the row to put right", async () => {
    expect(await bookManyAction({}, form({ ...many, guestName: " " }))).toMatchObject({
      message: "Booking 1: give the guest's name (up to 80 characters).",
      data: { row: 1 },
    });
    state.rpc.mockResolvedValue({
      data: null,
      error: { code: "22023", message: "Booking 12: choose how the guest will pay." },
    });
    expect(await bookManyAction({}, form(many))).toMatchObject({
      status: "error",
      data: { row: 12 },
    });
  });

  it("sends a room charge with its room, and names the row that has none", async () => {
    state.rpc.mockResolvedValue({ data: [], error: null });
    const charge = { ...many, payment: "room_charge" };
    expect(await bookManyAction({}, form(charge))).toMatchObject({
      message: "Booking 1: give the room number or stay reference to charge the room.",
      data: { row: 1 },
    });
    expect(await bookManyAction({}, form({ ...many, payment: "card" }))).toMatchObject({
      message: "Booking 1: choose how the guest will pay.",
      data: { row: 1 },
    });
    expect(state.rpc).not.toHaveBeenCalled();
    await bookManyAction({}, form({ ...charge, stayRef: "101" }));
    expect(state.rpc.mock.calls[0][1].p_bookings).toEqual([
      { guest_name: "Ada", guests: 2, guest_stay_ref: "101", payment: "room_charge" },
    ]);
  });

  it("does not need spa.book to block, nor spa.block to book", async () => {
    state.rpc.mockResolvedValue({ data: [], error: null });
    state.permissions = new Set(["spa.block"]);
    expect((await blockTimeAction({}, form(block))).status).toBe("success");
    state.permissions = new Set(["spa.book"]);
    expect((await bookManyAction({}, form(many))).status).toBe("success");
  });

  it("answers a drop with no usable input instead of throwing", async () => {
    expect(await moveGroupAction({} as never)).toMatchObject({ status: "error" });
  });
});

describe("a guest's copy of a booking", () => {
  it.each([
    [null, "booked"],
    ["2026-12-21T09:30:00Z", "confirmed"],
  ])("uses the words staff see: confirmed at %s reads %s", async (confirmed_at, status) => {
    state.permissions = new Set(["spa.manage"]);
    const row = { ref: "SPA-22222", status: "confirmed", confirmed_at };
    state.rpc.mockResolvedValue({ data: row, error: null });
    const r = await exportBookingAction({}, form({ bookingId: id(1) }));
    expect(r.data).toEqual({ ref: "SPA-22222", status, confirmed_at });
  });
});
