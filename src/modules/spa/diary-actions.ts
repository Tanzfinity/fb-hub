"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import {
  blockSeenRow,
  confirmBookingSchema,
  moveGroupSchema,
  parseBlockForm,
  parseBookManyForm,
  parseEditBlockForm,
  seenRows,
  unblockSchema,
  type DiaryFormProblem,
  type MoveGroupInput,
} from "./diary-schemas";

// The spa diary board's changes. runAction refreshes the whole workspace layout, so the diary, the
// department dashboard and the home page all show the change. Guest names are never logged.

const NS = "spa.diaryForms";
const book = { namespace: NS, module: "spa" as const, permissions: ["spa.book" as const] };
const block = {
  namespace: NS,
  module: "spa" as const,
  permissions: ["spa.block" as const],
};

/** The spa functions raise plain-English refusals with these codes; show them as they are. */
const SPA_CODES = new Set(["22023", "23P01", "55000", "P0002", "SP409"]);
async function spaDbError(error: PostgrestError): Promise<never> {
  if (SPA_CODES.has(error.code)) throw new ActionError(error.message);
  return throwDbError(error);
}

/** The 1-based row that "Booking 2: …" is about. */
const rowOf = (message: string) => Number(/^Booking (\d+):/.exec(message)?.[1]) || undefined;

async function refuse(problem: DiaryFormProblem | "invalid", t: Translate): Promise<never> {
  if (problem === "invalid") return invalidInput();
  throw new ActionError(t(`errors.${problem.key}`, { row: problem.row ?? 0 }));
}

/** Marks a whole booking as confirmed by the guest, or takes that back. */
export async function confirmBookingAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, book, async ({ ws, supabase, t }) => {
    const parsed = confirmBookingSchema.safeParse({
      bookingId: fd.get("bookingId"),
      confirmed: fd.get("confirmed"),
    });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("spa_confirm_booking", {
      p_org: ws.organisation.id,
      p_booking: parsed.data.bookingId,
      p_confirmed: parsed.data.confirmed,
    });
    if (error) return spaDbError(error);
    return { message: t(parsed.data.confirmed ? "confirm.done" : "confirm.undone") };
  });
}

/**
 * Moves an appointment and the guests booked with it. Takes plain values, so the diary can call it
 * from a drop: `status` is "success" (with `data.moved`, the appointments moved) or "error" with
 * the reason to show. The database decides whether the slot is free.
 */
export async function moveGroupAction(
  input: { orgSlug: string } & MoveGroupInput,
): Promise<ActionResult> {
  return runAction({ orgSlug: String(input?.orgSlug ?? "") }, book, async ({ ws, supabase, t }) => {
    const parsed = moveGroupSchema.safeParse(input);
    if (!parsed.success) return invalidInput();
    const { data, error } = await supabase.rpc("spa_move_group", {
      p_org: ws.organisation.id,
      p_appointment: parsed.data.appointmentId,
      p_therapist: parsed.data.therapistId,
      p_room: parsed.data.roomId,
      p_starts_at: parsed.data.startsAt,
      p_seen: seenRows(parsed.data.seen),
    });
    if (error) return spaDbError(error);
    const moved = Number(data ?? 1);
    return { message: t("moved", { count: moved }), data: { moved } };
  });
}

/**
 * P0001 is the block functions' "There are N bookings in that time" and nothing else. Only the
 * number is taken from it, so that one booking reads "There is 1 booking".
 */
function overlap(error: PostgrestError, t: Translate): ActionResult {
  const count = Number(/\d+/.exec(error.message)?.[0]);
  return {
    status: "error",
    message: count ? t("block.overlap", { count }) : error.message,
    data: { overlap: true },
  };
}

/** The block is not as this person's screen shows it: the form reads the diary again behind it. */
const stale = (message: string): ActionResult => ({
  status: "error",
  message,
  data: { stale: true },
});

/**
 * Blocks rooms and therapists for a time. When bookings are in the way and `force` was not sent,
 * the error carries `data.overlap`, so the form can offer "Block anyway".
 */
export async function blockTimeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, block, async ({ ws, supabase, t }) => {
    const parsed = parseBlockForm(fd);
    if (!parsed.ok) return refuse(parsed.problem, t);
    const d = parsed.value;
    const { data, error } = await supabase.rpc("spa_block_time", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_rooms: d.rooms,
      p_therapists: d.therapists,
      p_starts_at: d.startsAt,
      p_ends_at: d.endsAt,
      p_reason: d.reason,
      p_force: d.force,
    });
    if (error?.code === "P0001" && !d.force) return overlap(error, t);
    if (error) return spaDbError(error);
    return {
      message: t("block.done", { count: (data ?? []).length }),
      data: { ids: data ?? [] },
    };
  });
}

/** Changes one block: its time, its room or therapist, its reason. Refused if a colleague has since. */
export async function editBlockAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, block, async ({ ws, supabase, t }) => {
    const parsed = parseEditBlockForm(fd);
    if (!parsed.ok) return refuse(parsed.problem, t);
    const d = parsed.value;
    const { error } = await supabase.rpc("spa_edit_block", {
      p_org: ws.organisation.id,
      p_block: d.blockId,
      p_room: d.roomId,
      p_therapist: d.therapistId,
      p_starts_at: d.startsAt,
      p_ends_at: d.endsAt,
      p_reason: d.reason,
      p_force: d.force,
      p_seen: blockSeenRow(d.seen),
    });
    if (error?.code === "P0001" && !d.force) return overlap(error, t);
    if (error?.code === "SP409") return stale(t("edit.stale"));
    // 42501 is a block that is not there any more, or not theirs: the words fit both.
    if (error?.code === "42501") return stale(t("edit.gone"));
    if (error) return spaDbError(error);
    return { message: t("edit.done") };
  });
}

export async function unblockTimeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, block, async ({ ws, supabase, t }) => {
    const parsed = unblockSchema.safeParse({
      blockId: fd.get("blockId"),
      seen: fd.get("seen"),
    });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("spa_unblock_time", {
      p_org: ws.organisation.id,
      p_block: parsed.data.blockId,
      ...(parsed.data.seen ? { p_seen: blockSeenRow(parsed.data.seen) } : {}),
    });
    if (error?.code === "SP409") return stale(t("edit.stale"));
    // The function answers 42501 for a block that is not there, and for one that is not theirs, so
    // the words fit both. Not an error: the page refreshes and shows what is there now.
    if (error?.code === "42501") return { message: t("unblock.gone") };
    if (error) return spaDbError(error);
    return { message: t("unblock.done") };
  });
}

/**
 * Several separate bookings of one session at one time: all are saved, or none. A refusal about
 * one row carries it as `data.row` (from 1).
 */
export async function bookManyAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, book, async ({ ws, supabase, t }) => {
    const parsed = parseBookManyForm(fd);
    if (!parsed.ok) {
      const { problem } = parsed;
      if (problem === "invalid" || !problem.row) return refuse(problem, t);
      const { key, row } = problem;
      return { status: "error", message: t(`errors.${key}`, { row }), data: { row } };
    }
    const d = parsed.value;
    const { data, error } = await supabase.rpc("spa_book_many", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_treatment: d.treatmentId,
      p_room: d.roomId,
      p_starts_at: d.startsAt,
      p_bookings: d.bookings as unknown as Json,
    });
    const row = error && SPA_CODES.has(error.code) ? rowOf(error.message) : undefined;
    if (error && row) return { status: "error", message: error.message, data: { row } };
    if (error) return spaDbError(error);
    const saved = (data ?? []) as { booking_id: string; ref: string }[];
    return {
      message: t("thermal.done", {
        count: saved.length,
        refs: saved.map((b) => b.ref).join(", "),
      }),
      data: { bookings: saved },
    };
  });
}
