"use server";

import { z } from "zod";
import type { ActionResult } from "./action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "./server-action";
import { uuidSchema } from "./schemas";
import { nowMs } from "./time";

const itemSchema = z.object({
  kind: z.string().regex(/^[a-z_]{1,40}$/),
  ref: uuidSchema,
});

/** How long a snooze lasts: a number of hours, or until 08:00 tomorrow (London). */
const SNOOZES = ["1", "4", "tomorrow"] as const;

function snoozeUntil(choice: (typeof SNOOZES)[number]): string {
  if (choice !== "tomorrow") return new Date(nowMs() + Number(choice) * 3600_000).toISOString();
  // 08:00 tomorrow in London: find tomorrow's date there, then the UTC instant of 08:00.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(
    new Date(nowMs()),
  );
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const day = tomorrow.toISOString().slice(0, 10);
  for (const offset of [0, 1]) {
    const guess = new Date(`${day}T${String(8 - offset).padStart(2, "0")}:00:00Z`);
    const hour = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(guess);
    if (hour === "08") return guess.toISOString();
  }
  return new Date(`${day}T08:00:00Z`).toISOString();
}

async function setItem(
  formData: FormData,
  action: "take" | "assign" | "release" | "snooze" | "unsnooze",
  extra: (t: (key: string) => string) => Promise<{
    owner?: string | null;
    until?: string | null;
    note?: string | null;
  }> = async () => ({}),
): Promise<ActionResult> {
  return runAction(
    formData,
    { namespace: "actionCentre", permissions: ["actions.manage"] },
    async ({ ws, supabase, t }) => {
      const item = itemSchema.safeParse({ kind: formData.get("kind"), ref: formData.get("ref") });
      if (!item.success) await invalidInput();
      const { owner, until, note } = await extra(t);
      const { error } = await supabase.rpc("set_action_item", {
        p_org: ws.organisation.id,
        p_kind: item.data!.kind,
        p_ref: item.data!.ref,
        p_action: action,
        p_owner: owner ?? null,
        p_until: until ?? null,
        p_note: note ?? null,
      });
      if (error) {
        if (error.code === "P0002") throw new ActionError(t("errors.gone"));
        if (error.code === "22023") throw new ActionError(t("errors.notAllowed"));
        await throwDbError(error);
      }
      return { message: t(`done.${action}`) };
    },
  );
}

export async function takeActionItem(_: ActionResult, formData: FormData) {
  return setItem(formData, "take");
}

export async function releaseActionItem(_: ActionResult, formData: FormData) {
  return setItem(formData, "release");
}

export async function assignActionItem(_: ActionResult, formData: FormData) {
  return setItem(formData, "assign", async () => {
    const owner = uuidSchema.safeParse(formData.get("owner"));
    if (!owner.success) await invalidInput();
    return { owner: owner.data };
  });
}

export async function snoozeActionItem(_: ActionResult, formData: FormData) {
  return setItem(formData, "snooze", async () => {
    const parsed = z
      .object({
        for: z.enum(SNOOZES),
        note: z.string().trim().max(200).optional(),
      })
      .safeParse({ for: formData.get("for"), note: formData.get("note") ?? undefined });
    if (!parsed.success) await invalidInput();
    return { until: snoozeUntil(parsed.data!.for), note: parsed.data!.note || null };
  });
}

export async function unsnoozeActionItem(_: ActionResult, formData: FormData) {
  return setItem(formData, "unsnooze");
}

/** Escalation settings: how soon items rise in priority and when alerts are sent. */
export async function saveActionSettings(_: ActionResult, formData: FormData) {
  return runAction(
    formData,
    { namespace: "actionCentre", permissions: ["org.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = z
        .object({
          raise: z.coerce.number().int().min(1).max(168),
          alert: z.coerce.number().int().min(1).max(168),
          alertsOn: z.boolean(),
        })
        .safeParse({
          raise: formData.get("raise"),
          alert: formData.get("alert"),
          alertsOn: formData.get("alertsOn") === "on",
        });
      if (!parsed.success) await invalidInput();
      const { error } = await supabase.from("action_settings").upsert(
        {
          organisation_id: ws.organisation.id,
          raise_after_hours: parsed.data!.raise,
          alert_after_hours: parsed.data!.alert,
          alerts_on: parsed.data!.alertsOn,
        },
        { onConflict: "organisation_id" },
      );
      if (error) await throwDbError(error);
      return { message: t("settings.saved") };
    },
  );
}
