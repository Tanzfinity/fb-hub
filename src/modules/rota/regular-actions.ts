"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { mondayOf } from "./week";

/**
 * Regular schedules: a person's usual shifts at a property, used by "Build
 * week" on the rota board. Adding one changes no rota; the board shows the
 * shifts as unsaved changes when the manager builds a week from them.
 */

const MANAGE = {
  namespace: "rota",
  module: "rota" as const,
  permissions: ["rota.manage" as const],
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const blank = (v: FormDataEntryValue | null) => (v === "" || v === null ? undefined : v);

export async function addRegularShift(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({
        locationId: z.uuid(),
        membershipId: z.uuid(),
        departmentId: z.uuid().optional(),
        weekday: z.coerce.number().int().min(1).max(7),
        start: z.string().regex(TIME),
        end: z.string().regex(TIME),
        breakMinutes: z.coerce.number().int().min(0).max(600).default(0),
        roleLabel: z.string().trim().max(60).optional(),
        everyWeeks: z.enum(["1", "2"]),
        firstWeek: z.string().regex(DATE),
        endsOn: z.string().regex(DATE).optional(),
      })
      .safeParse({
        locationId: fd.get("locationId"),
        membershipId: fd.get("membershipId"),
        departmentId: blank(fd.get("departmentId")),
        weekday: fd.get("weekday"),
        start: fd.get("start"),
        end: fd.get("end"),
        breakMinutes: blank(fd.get("breakMinutes")),
        roleLabel: blank(fd.get("roleLabel")),
        everyWeeks: fd.get("everyWeeks"),
        firstWeek: fd.get("firstWeek"),
        endsOn: blank(fd.get("endsOn")),
      });
    if (!parsed.success) return invalidInput();
    const d = parsed.data;
    if (d.start === d.end) throw new ActionError(t("regular.sameTimes"));
    const anchor = mondayOf(d.firstWeek);
    if (d.endsOn && d.endsOn < anchor) throw new ActionError(t("regular.endBeforeStart"));
    const { error } = await supabase.from("rota_regular_shifts").insert({
      organisation_id: ws.organisation.id,
      location_id: d.locationId,
      membership_id: d.membershipId,
      department_id: d.departmentId ?? null,
      weekday: d.weekday,
      start_time: d.start,
      end_time: d.end,
      break_minutes: d.breakMinutes,
      role_label: d.roleLabel || null,
      every_weeks: Number(d.everyWeeks),
      anchor_week: anchor,
      starts_on: anchor,
      ends_on: d.endsOn ?? null,
    });
    if (error) await throwDbError(error);
    return { message: t("regular.added") };
  });
}

export async function deleteRegularShift(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("regularId"));
    if (!id.success) return invalidInput();
    const { data, error } = await supabase
      .from("rota_regular_shifts")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: t("regular.removed") };
  });
}
