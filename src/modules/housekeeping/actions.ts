"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ForbiddenError, type PermissionKey } from "@/core/permissions";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { OCCUPANCIES, SERVICES, parseRoomNumbers, parseTime } from "./constants";
import { faultSchema, keepDaysSchema, lostItemSchema, lostStatusSchema } from "./lost";

const NS = "housekeeping";

/** A database refusal says whose work this is; anything else is reported as usual. */
async function throwRefused(error: Parameters<typeof throwDbError>[0]): Promise<never> {
  if (error.code !== "42501") return throwDbError(error);
  const t = await getTranslations("housekeeping.departmentLimits");
  throw new ActionError(t("refused"));
}
const MODULE = "housekeeping" as const;

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null || (typeof v === "string" && v.trim() === "")
    ? null
    : v;
const optionalText = (max: number) =>
  z.preprocess(emptyToNull, z.string().trim().max(max).nullable());
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());

function fields(fd: FormData, names: string[]) {
  return Object.fromEntries(names.map((n) => [n, fd.get(n)]));
}

// Set-up (housekeeping.manage) ---------------------------------------------------------------

export async function saveRoomType(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase, base }) => {
      const parsed = z
        .object({
          roomTypeId: optionalUuid,
          locationId: optionalUuid,
          name: z.string().trim().min(1).max(60),
          cleanTemplateId: optionalUuid,
          inspectTemplateId: optionalUuid,
          minutes: z.preprocess(emptyToNull, z.coerce.number().int().min(1).max(480).nullable()),
        })
        .safeParse(
          fields(fd, [
            "roomTypeId",
            "locationId",
            "name",
            "cleanTemplateId",
            "inspectTemplateId",
            "minutes",
          ]),
        );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("hk_save_room_type", {
        p_org: ws.organisation.id,
        p_room_type_id: d.roomTypeId,
        p_location_id: d.locationId,
        p_name: d.name,
        p_clean_template_id: d.cleanTemplateId,
        p_inspect_template_id: d.inspectTemplateId,
        p_standard_minutes: d.minutes,
      });
      if (error) await throwRefused(error);
      if (d.roomTypeId) destination = `${base}/housekeeping/setup?tab=types`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function setRoomTypeArchived(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ roomTypeId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse(fields(fd, ["roomTypeId", "archived"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("hk_set_room_type_archived", {
        p_org: ws.organisation.id,
        p_room_type_id: parsed.data.roomTypeId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await throwRefused(error);
    },
  );
}

export async function saveRoom(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase, base }) => {
      const parsed = z
        .object({
          roomId: z.uuid(),
          roomTypeId: z.uuid(),
          number: z.string().trim().min(1).max(20),
          floor: optionalText(40),
          zone: optionalText(40),
          departmentId: optionalUuid,
        })
        .safeParse(fields(fd, ["roomId", "roomTypeId", "number", "floor", "zone", "departmentId"]));
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const { error } = await supabase.rpc("hk_save_room", {
        p_org: ws.organisation.id,
        p_room_id: d.roomId,
        p_location_id: null,
        p_room_type_id: d.roomTypeId,
        p_number: d.number,
        p_floor: d.floor,
        p_zone: d.zone,
        p_department_id: d.departmentId,
      });
      if (error) await throwRefused(error);
      destination = `${base}/housekeeping/setup?tab=rooms`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function addRooms(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          locationId: z.uuid(),
          roomTypeId: z.uuid(),
          numbers: z.string().max(4000),
          floor: optionalText(40),
          zone: optionalText(40),
          departmentId: optionalUuid,
        })
        .safeParse(
          fields(fd, ["locationId", "roomTypeId", "numbers", "floor", "zone", "departmentId"]),
        );
      if (!parsed.success) return invalidInput();
      const d = parsed.data;
      const numbers = parseRoomNumbers(d.numbers);
      if (!numbers) throw new ActionError(t("setup.numbersInvalid"));
      const { data, error } = await supabase.rpc("hk_add_rooms", {
        p_org: ws.organisation.id,
        p_location_id: d.locationId,
        p_room_type_id: d.roomTypeId,
        p_numbers: numbers,
        p_floor: d.floor,
        p_zone: d.zone,
        p_department_id: d.departmentId,
      });
      if (error) await throwRefused(error);
      return { status: "success", message: t("setup.roomsAdded", { count: data ?? 0 }) };
    },
  );
}

export async function setRoomArchived(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase, base }) => {
      const parsed = z
        .object({ roomId: z.uuid(), archived: z.enum(["0", "1"]) })
        .safeParse(fields(fd, ["roomId", "archived"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("hk_set_room_archived", {
        p_org: ws.organisation.id,
        p_room_id: parsed.data.roomId,
        p_archived: parsed.data.archived === "1",
      });
      if (error) await throwRefused(error);
      if (parsed.data.archived === "1") destination = `${base}/housekeeping/setup?tab=rooms`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function saveSettings(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          locationId: z.uuid(),
          inspectionRequired: z.enum(["0", "1"]),
          occupancyByView: z.enum(["0", "1"]),
          checkInTime: z.string().max(8),
          lostKeepDays: z.string().max(6),
        })
        .safeParse(
          fields(fd, [
            "locationId",
            "inspectionRequired",
            "occupancyByView",
            "checkInTime",
            "lostKeepDays",
          ]),
        );
      if (!parsed.success) return invalidInput();
      const time = parseTime(parsed.data.checkInTime);
      if (!time) throw new ActionError(t("setup.timeInvalid"));
      const keepDays = keepDaysSchema.safeParse(parsed.data.lostKeepDays);
      if (!keepDays.success) throw new ActionError(t("setup.keepDaysInvalid"));
      const { error } = await supabase.rpc("hk_save_settings", {
        p_org: ws.organisation.id,
        p_location_id: parsed.data.locationId,
        p_inspection_required: parsed.data.inspectionRequired === "1",
        p_occupancy_by_view: parsed.data.occupancyByView === "1",
        p_check_in_time: time,
        p_lost_keep_days: keepDays.data,
      });
      if (error) await throwRefused(error);
    },
  );
}

// The room workflow ---------------------------------------------------------------------------

const roomAndClient = z.object({ roomId: z.uuid(), clientId: z.uuid() });

// Workflow actions need one of several keys (runAction's list means "all of"), so they check
// with requireAny; the hk_* functions check the exact rule again for the room.

export async function startClean(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws.permissions, [
      "housekeeping.clean",
      "housekeeping.inspect",
      "housekeeping.manage",
    ]);
    const parsed = roomAndClient.safeParse(fields(fd, ["roomId", "clientId"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hk_start_clean", {
      p_org: ws.organisation.id,
      p_room_id: parsed.data.roomId,
      p_client_id: parsed.data.clientId,
    });
    if (error) await throwRefused(error);
    return { status: "success", message: t("room.cleaningStarted") };
  });
}

export async function finishClean(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws.permissions, [
      "housekeeping.clean",
      "housekeeping.inspect",
      "housekeeping.manage",
    ]);
    const parsed = roomAndClient.safeParse(fields(fd, ["roomId", "clientId"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hk_finish_clean", {
      p_org: ws.organisation.id,
      p_room_id: parsed.data.roomId,
      p_client_id: parsed.data.clientId,
    });
    if (error) await throwRefused(error);
    return { status: "success", message: t("room.cleaningFinished") };
  });
}

export async function startInspection(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase }) => {
    requireAny(ws.permissions, ["housekeeping.inspect", "housekeeping.manage"]);
    const parsed = roomAndClient.safeParse(fields(fd, ["roomId", "clientId"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hk_start_inspection", {
      p_org: ws.organisation.id,
      p_room_id: parsed.data.roomId,
      p_client_id: parsed.data.clientId,
    });
    if (error) await throwRefused(error);
  });
}

export async function inspectRoom(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws.permissions, ["housekeeping.inspect", "housekeeping.manage"]);
    const parsed = roomAndClient
      .extend({ passed: z.enum(["0", "1"]), note: optionalText(500) })
      .safeParse(fields(fd, ["roomId", "clientId", "passed", "note"]));
    if (!parsed.success) return invalidInput();
    const passed = parsed.data.passed === "1";
    if (!passed && !parsed.data.note) throw new ActionError(t("room.noteRequired"));
    const { error } = await supabase.rpc("hk_inspect", {
      p_org: ws.organisation.id,
      p_room_id: parsed.data.roomId,
      p_passed: passed,
      p_note: parsed.data.note,
      p_client_id: parsed.data.clientId,
    });
    if (error) await throwRefused(error);
    return {
      status: "success",
      message: passed ? t("room.inspectionPassed") : t("room.sentBack"),
    };
  });
}

/** Assignment and priority for one room (room page) or several (assign page). */
export async function planRooms(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws.permissions, ["housekeeping.inspect", "housekeeping.manage"]);
    const parsed = z
      .object({
        roomIds: z.array(z.uuid()).min(1).max(500),
        assignee: z.string().max(40),
        priority: z.enum(["", "0", "1", "2", "3"]),
      })
      .safeParse({
        roomIds: fd.getAll("roomIds"),
        assignee: String(fd.get("assignee") ?? "keep"),
        priority: String(fd.get("priority") ?? ""),
      });
    if (!parsed.success) throw new ActionError(t("assign.chooseRooms"));
    const { roomIds, assignee, priority } = parsed.data;
    if (assignee !== "keep") {
      const membership = assignee === "none" ? null : z.uuid().safeParse(assignee);
      if (membership && !membership.success) return invalidInput();
      const { error } = await supabase.rpc("hk_assign", {
        p_org: ws.organisation.id,
        p_room_ids: roomIds,
        p_membership_id: membership ? membership.data : null,
      });
      if (error) await throwRefused(error);
    }
    if (priority !== "") {
      const { error } = await supabase.rpc("hk_set_priority", {
        p_org: ws.organisation.id,
        p_room_ids: roomIds,
        p_priority: Number(priority),
      });
      if (error) await throwRefused(error);
    }
  });
}

export async function setOccupancy(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase }) => {
    // housekeeping.manage or housekeeping.occupancy, or anyone on the board when the property
    // allows it: the database decides (hk_set_occupancy reads the property setting).
    requireAny(ws.permissions, [
      "housekeeping.view",
      "housekeeping.clean",
      "housekeeping.inspect",
      "housekeeping.manage",
      "housekeeping.occupancy",
    ]);
    const parsed = z
      .object({ roomId: z.uuid(), occupancy: z.enum(OCCUPANCIES) })
      .safeParse(fields(fd, ["roomId", "occupancy"]));
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("hk_set_occupancy", {
      p_org: ws.organisation.id,
      p_room_id: parsed.data.roomId,
      p_occupancy: parsed.data.occupancy,
    });
    if (error) await throwRefused(error);
  });
}

export async function setService(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({ roomId: z.uuid(), service: z.enum(SERVICES), note: optionalText(500) })
        .safeParse(fields(fd, ["roomId", "service", "note"]));
      if (!parsed.success) return invalidInput();
      if (parsed.data.service !== "in_service" && !parsed.data.note)
        throw new ActionError(t("room.reasonRequired"));
      const { error } = await supabase.rpc("hk_set_service", {
        p_org: ws.organisation.id,
        p_room_id: parsed.data.roomId,
        p_service: parsed.data.service,
        p_note: parsed.data.note,
      });
      if (error) await throwRefused(error);
    },
  );
}

// Faults to Maintenance -------------------------------------------------------------------------

export async function reportFault(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    requireAny(ws.permissions, [
      "housekeeping.clean",
      "housekeeping.inspect",
      "housekeeping.manage",
    ]);
    if (!ws.enabledModules.has("maintenance")) throw new ActionError(t("fault.maintenanceOff"));
    const parsed = faultSchema.safeParse(
      fields(fd, ["roomId", "clientId", "title", "details", "priority", "outOfOrder"]),
    );
    if (!parsed.success) throw new ActionError(t("fault.titleInvalid"));
    const d = parsed.data;
    const { error } = await supabase.rpc("hk_report_fault", {
      p_org: ws.organisation.id,
      p_room_id: d.roomId,
      p_title: d.title,
      p_details: d.details,
      p_priority: d.priority,
      p_out_of_order: d.outOfOrder,
      p_client_id: d.clientId,
    });
    if (error) await throwRefused(error);
    return { message: t("fault.sent") };
  });
}

// Lost property -----------------------------------------------------------------------------

export async function logLostItem(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: MODULE },
    async ({ ws, supabase, t, base }) => {
      requireAny(ws.permissions, [
        "housekeeping.clean",
        "housekeeping.inspect",
        "housekeeping.manage",
      ]);
      const parsed = lostItemSchema.safeParse(
        fields(fd, [
          "locationId",
          "roomId",
          "description",
          "category",
          "storage",
          "foundAt",
          "clientId",
        ]),
      );
      if (!parsed.success) throw new ActionError(t("lost.itemInvalid"));
      const d = parsed.data;
      const { data, error } = await supabase.rpc("hk_log_lost_item", {
        p_org: ws.organisation.id,
        p_location_id: d.locationId,
        p_room_id: d.roomId,
        p_description: d.description,
        p_category: d.category,
        p_storage_location: d.storage,
        p_found_at: d.foundAt,
        p_client_id: d.clientId,
      });
      if (error) await throwRefused(error);
      destination = `${base}/housekeeping/lost/${data}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function setLostStatus(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: MODULE }, async ({ ws, supabase, t }) => {
    const parsed = lostStatusSchema.safeParse(fields(fd, ["itemId", "status", "note"]));
    if (!parsed.success) {
      if (fd.get("status") === "disposed") throw new ActionError(t("lost.reasonRequired"));
      return invalidInput();
    }
    const d = parsed.data;
    requireAny(
      ws.permissions,
      d.status === "disposed" ? ["housekeeping.lost_dispose"] : ["housekeeping.manage"],
    );
    const { error } = await supabase.rpc("hk_set_lost_status", {
      p_org: ws.organisation.id,
      p_item_id: d.itemId,
      p_status: d.status,
      p_note: d.note,
    });
    if (error) await throwRefused(error);
  });
}

export async function setLostOwner(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: MODULE, permissions: ["housekeeping.manage"] },
    async ({ ws, supabase }) => {
      const parsed = z
        .object({ itemId: z.uuid(), name: optionalText(120), contact: optionalText(200) })
        .safeParse(fields(fd, ["itemId", "name", "contact"]));
      if (!parsed.success) return invalidInput();
      const { error } = await supabase.rpc("hk_set_lost_owner", {
        p_org: ws.organisation.id,
        p_item_id: parsed.data.itemId,
        p_owner_name: parsed.data.name,
        p_owner_contact: parsed.data.contact,
      });
      if (error) await throwRefused(error);
    },
  );
}

/** At least one of the keys (runAction's list means "all of"). */
function requireAny(held: ReadonlySet<PermissionKey>, keys: PermissionKey[]) {
  if (!keys.some((k) => held.has(k))) throw new ForbiddenError(keys[0]);
}
