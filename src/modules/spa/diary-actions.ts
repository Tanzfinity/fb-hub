"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import type { PermissionKey } from "@/core/permissions";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Supabase,
  type Translate,
} from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import {
  confirmBookingSchema,
  moveGroupSchema,
  parseBlockForm,
  parseBookManyForm,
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
  // TEMPORARY cast: the key arrives with agent/spa-board-db.
  permissions: ["spa.block" as PermissionKey],
};

// TEMPORARY until agent/spa-board-db brings the generated types for these functions.
const untyped = (supabase: Supabase) =>
  supabase as unknown as {
    rpc: (
      name: string,
      args: Record<string, unknown>,
    ) => Promise<{ data: unknown; error: PostgrestError | null }>;
  };

/** The spa functions raise plain-English refusals with these codes; show them as they are. */
const SPA_CODES = new Set(["22023", "23P01", "55000", "P0002"]);
async function spaDbError(error: PostgrestError): Promise<never> {
  if (SPA_CODES.has(error.code)) throw new ActionError(error.message);
  return throwDbError(error);
}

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
    const { error } = await untyped(supabase).rpc("spa_confirm_booking", {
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
    const { data, error } = await untyped(supabase).rpc("spa_move_group", {
      p_org: ws.organisation.id,
      p_appointment: parsed.data.appointmentId,
      p_therapist: parsed.data.therapistId,
      p_room: parsed.data.roomId,
      p_starts_at: parsed.data.startsAt,
    });
    if (error) return spaDbError(error);
    const moved = Number(data ?? 1);
    return { message: t("moved", { count: moved }), data: { moved } };
  });
}

/**
 * Blocks rooms and therapists for a time. When bookings are in the way and `force` was not sent,
 * the error carries `data.overlap`, so the form can offer "Block anyway".
 */
export async function blockTimeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, block, async ({ ws, supabase, t }) => {
    const parsed = parseBlockForm(fd);
    if (!parsed.ok) return refuse(parsed.problem, t);
    const d = parsed.value;
    const { data, error } = await untyped(supabase).rpc("spa_block_time", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_rooms: d.rooms,
      p_therapists: d.therapists,
      p_starts_at: d.startsAt,
      p_ends_at: d.endsAt,
      p_reason: d.reason,
      p_force: d.force,
    });
    // P0001 is this function's "There are N bookings in that time" and nothing else.
    if (error?.code === "P0001" && !d.force) {
      return { status: "error", message: error.message, data: { overlap: true } };
    }
    if (error) return spaDbError(error);
    return {
      message: t("block.done", { count: ((data ?? []) as string[]).length }),
      data: { ids: data ?? [] },
    };
  });
}

export async function unblockTimeAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, block, async ({ ws, supabase, t }) => {
    const parsed = unblockSchema.safeParse({ blockId: fd.get("blockId") });
    if (!parsed.success) return invalidInput();
    const { error } = await untyped(supabase).rpc("spa_unblock_time", {
      p_org: ws.organisation.id,
      p_block: parsed.data.blockId,
    });
    if (error) return spaDbError(error);
    return { message: t("unblock.done") };
  });
}

/** Several separate bookings of one session at one time: all are saved, or none. */
export async function bookManyAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, book, async ({ ws, supabase, t }) => {
    const parsed = parseBookManyForm(fd);
    if (!parsed.ok) return refuse(parsed.problem, t);
    const d = parsed.value;
    const { data, error } = await untyped(supabase).rpc("spa_book_many", {
      p_org: ws.organisation.id,
      p_location: d.locationId,
      p_treatment: d.treatmentId,
      p_room: d.roomId,
      p_starts_at: d.startsAt,
      p_bookings: d.bookings as unknown as Json,
    });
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
