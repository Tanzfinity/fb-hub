"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { invalidInput, runAction, throwDbError } from "@/core/server-action";

const birthdaySchema = z.object({
  day: z.coerce.number().int().min(1).max(31),
  month: z.coerce.number().int().min(1).max(12),
});

/** Shares the person's own birthday (day and month only) with their team. Optional. */
export async function shareBirthday(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: "me.birthday" }, async ({ ws, supabase, t }) => {
    const parsed = birthdaySchema.safeParse({ day: fd.get("day"), month: fd.get("month") });
    if (!parsed.success) return invalidInput();
    await supabase.from("birthdays").delete().eq("membership_id", ws.membershipId);
    const { error } = await supabase.from("birthdays").insert({
      organisation_id: ws.organisation.id,
      birth_day: parsed.data.day,
      birth_month: parsed.data.month,
    });
    if (error) await throwDbError(error);
    return { message: t("saved") };
  });
}

/** Stops sharing the person's birthday and deletes it. */
export async function removeBirthday(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: "me.birthday" }, async ({ ws, supabase, t }) => {
    const { error } = await supabase
      .from("birthdays")
      .delete()
      .eq("membership_id", ws.membershipId);
    if (error) await throwDbError(error);
    return { message: t("removed") };
  });
}

/** Turns the person's own shift reminders (and "not clocked in" notices) on or off. */
export async function setShiftReminders(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: "me.shiftReminders", module: "rota" },
    async ({ ws, supabase, t }) => {
      const parsed = z.enum(["on", "off"]).safeParse(fd.get("reminders"));
      if (!parsed.success) return invalidInput();
      const on = parsed.data === "on";
      const { error } = await supabase.rpc("set_my_shift_reminders", {
        p_org: ws.organisation.id,
        p_on: on,
      });
      if (error) await throwDbError(error);
      return { message: t(on ? "turnedOn" : "turnedOff") };
    },
  );
}
