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
import { londonToday } from "@/core/time";
import { connectionSchema, locationSchema, roomsFromSchema, roomsSchema } from "./schemas";
import { twoStepOk } from "@/core/two-step";

const OPTIONS: Parameters<typeof runAction>[1] = {
  namespace: "pms",
  module: "pms",
  permissions: ["pms.manage"],
};

/** Database errors with their own wording here; everything else goes to throwDbError. */
async function pmsDbError(error: PostgrestError, t: Translate): Promise<never> {
  if (error.hint === "pms_rate_limited") throw new ActionError(t("errors.rateLimited"));
  // Two first saves for the same property at the same moment: the second hits the unique key.
  if (error.code === "23505") throw new ActionError(t("errors.conflict"));
  return throwDbError(error);
}

/** Use practice figures, or set up (or change) the RezLynx connection. */
export async function saveConnection(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const where = locationSchema.safeParse({ locationId: fd.get("locationId") });
    const parsed = connectionSchema.safeParse({
      mode: fd.get("mode"),
      siteId: fd.get("siteId"),
      interfaceId: fd.get("interfaceId"),
      operatorCode: fd.get("operatorCode"),
      endpointKey: fd.get("endpointKey"),
      password: fd.get("password"),
      roomsToSell: fd.get("roomsToSell"),
    });
    if (!where.success || !parsed.success) return invalidInput();
    const d = parsed.data;
    const pw = d.mode === "live" ? d.password : null;
    // The database refuses a password without two-step sign-in too; this gives the reason.
    if (pw !== null && !twoStepOk(ws)) throw new ActionError(t("errors.needsMfa"));
    const { error } = await supabase.rpc("pms_save_connection", {
      p_location: where.data.locationId,
      p_mode: d.mode,
      p_site_id: d.siteId,
      p_interface_id: d.interfaceId,
      p_operator_code: d.operatorCode,
      p_password: pw,
      p_endpoint_key: d.endpointKey,
      p_rooms_to_sell: d.roomsToSell,
    });
    if (error) await pmsDbError(error, t);
    return { message: d.mode === "practice" ? t("saved.practice") : t("saved.live") };
  });
}

/** Rooms to sell (used for occupancy). Empty clears it. */
export async function setRooms(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const where = locationSchema.safeParse({ locationId: fd.get("locationId") });
    const parsed = roomsSchema.safeParse({ roomsToSell: fd.get("roomsToSell") });
    if (!where.success) return invalidInput();
    if (!parsed.success) throw new ActionError(t("errors.rooms"));
    const from = roomsFromSchema.safeParse(fd.get("roomsFrom"));
    if (!from.success || (from.data && from.data > londonToday()))
      throw new ActionError(t("errors.roomsFrom"));
    const rooms = { p_location: where.data.locationId, p_rooms: parsed.data.roomsToSell };
    const { error } = from.data
      ? await supabase.rpc("pms_set_rooms_from", { ...rooms, p_from: from.data })
      : await supabase.rpc("pms_set_rooms", rooms);
    if (error) await pmsDbError(error, t);
    return { message: t("saved.rooms") };
  });
}

/** Takes one start date of the number of rooms away: the number before it counts on. */
export async function removeRoomsFrom(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const where = locationSchema.safeParse({ locationId: fd.get("locationId") });
    const from = roomsFromSchema.safeParse(fd.get("roomsFrom"));
    if (!where.success || !from.success || !from.data) return invalidInput();
    const { error } = await supabase.rpc("pms_remove_rooms_from", {
      p_location: where.data.locationId,
      p_from: from.data,
    });
    if (error) await pmsDbError(error, t);
    return { message: t("saved.roomsRemoved") };
  });
}

/** Removes the connection, its saved password and the figures from today on. */
export async function disconnect(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const where = locationSchema.safeParse({ locationId: fd.get("locationId") });
    if (!where.success) return invalidInput();
    const { error } = await supabase.rpc("pms_disconnect", { p_location: where.data.locationId });
    if (error) await pmsDbError(error, t);
    return { message: t("saved.disconnected") };
  });
}

/** Queues a sync for the property now (at most once a minute). */
export async function syncNow(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const where = locationSchema.safeParse({ locationId: fd.get("locationId") });
    if (!where.success) return invalidInput();
    const { error } = await supabase.rpc("pms_request_sync", { p_location: where.data.locationId });
    if (error) await pmsDbError(error, t);
    // Practice figures are filled at once; a live sync runs in the background.
    return {
      message: fd.get("mode") === "practice" ? t("saved.practiceSynced") : t("saved.syncQueued"),
    };
  });
}
