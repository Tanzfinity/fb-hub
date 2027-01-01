"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { can } from "@/core/tenancy";
import { uuidSchema } from "@/core/schemas";

import { HANDOVER_KINDS, SEVERITIES } from "./constants";
import { loaded } from "@/lib/supabase/loaded";

const NS = "handovers";

const handoverSchema = z.object({
  locationId: z.uuid(),
  departmentId: z.uuid().nullable(),
  shiftLabel: z.string().trim().min(1, "shift").max(60, "shift"),
  notes: z.string().trim().max(2000).default(""),
  items: z
    .array(
      z.object({
        kind: z.enum(HANDOVER_KINDS),
        severity: z.enum(SEVERITIES),
        body: z.string().trim().min(1).max(1000),
      }),
    )
    .max(50),
});

export async function createHandover(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "handovers", permissions: ["handovers.write"] },
    async ({ ws, supabase, t, base }) => {
      let payload: unknown;
      try {
        payload = JSON.parse(String(fd.get("payload") ?? ""));
      } catch {
        return invalidInput();
      }
      const parsed = handoverSchema.safeParse(payload);
      if (!parsed.success) {
        throw new ActionError(
          parsed.error.issues[0]?.message === "shift" ? t("errors.shift") : t("errors.generic"),
        );
      }
      const d = parsed.data;
      if (!d.notes && d.items.length === 0) throw new ActionError(t("errors.empty"));

      // The handover and its items are saved together (one transaction), so a
      // failure can't leave a handover without its items for a retry to duplicate.
      const { data: handoverId, error } = await supabase.rpc("create_handover", {
        p_org: ws.organisation.id,
        p_location: d.locationId,
        p_department: d.departmentId ?? null,
        p_shift_label: d.shiftLabel,
        p_notes: d.notes || null,
        p_items: d.items.map((i) => ({ kind: i.kind, severity: i.severity, body: i.body })),
      });
      if (error) await throwDbError(error);
      destination = `${base}/handovers/${handoverId}?created=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function acknowledgeHandover(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "handovers", permissions: ["handovers.acknowledge"] },
    async ({ ws, supabase, t }) => {
      const id = uuidSchema.safeParse(fd.get("handoverId"));
      if (!id.success) return invalidInput();
      const { data, error } = await supabase
        .from("handovers")
        .update({ acknowledged_at: new Date().toISOString() })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      return { message: t("acknowledged") };
    },
  );
}

/** Marks several handovers as read at once (the Approvals inbox's "Mark all as read"). */
export async function acknowledgeHandovers(_: ActionResult, fd: FormData) {
  return runAction(
    fd,
    { namespace: NS, module: "handovers", permissions: ["handovers.acknowledge"] },
    async ({ ws, supabase, t }) => {
      const ids = z.array(uuidSchema).min(1).max(100).safeParse(fd.getAll("handoverId"));
      if (!ids.success) return invalidInput();
      const { data, error } = await supabase
        .from("handovers")
        .update({ acknowledged_at: new Date().toISOString() })
        .in("id", [...new Set(ids.data)])
        .eq("organisation_id", ws.organisation.id)
        .is("acknowledged_at", null)
        .select("id");
      if (error) await throwDbError(error);
      return { message: t("acknowledgedMany", { count: data?.length ?? 0 }) };
    },
  );
}

export async function setHandoverItemStatus(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "handovers" }, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("itemId"));
    const status = z.enum(["open", "resolved"]).safeParse(fd.get("status"));
    if (!id.success || !status.success) return invalidInput();
    const { data, error } = await supabase
      .from("handover_items")
      .update({ status: status.data })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    return { message: status.data === "resolved" ? t("itemResolved") : t("itemReopened") };
  });
}

/** Turns a handover issue into a task so it is owned and tracked to completion. */
export async function convertItemToTask(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "handovers" }, async ({ ws, supabase, t }) => {
    if (!ws.enabledModules.has("tasks")) throw new ActionError(t("errors.tasksOff"));
    const id = uuidSchema.safeParse(fd.get("itemId"));
    if (!id.success) return invalidInput();
    const { data: item } = await loaded(
      supabase
        .from("handover_items")
        .select("id, body, severity, kind, converted_task_id, handover_id")
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!item || item.converted_task_id) return invalidInput();
    const { data: handover } = await loaded(
      supabase
        .from("handovers")
        .select("location_id, department_id")
        .eq("id", item.handover_id)
        .eq("organisation_id", ws.organisation.id)
        .maybeSingle(),
    );
    if (!handover) return invalidInput();

    const { data: task, error } = await supabase
      .from("tasks")
      .insert({
        organisation_id: ws.organisation.id,
        location_id: handover.location_id,
        // The task is for the department of the handover, as the note was.
        department_id: handover.department_id,
        title: item.body.slice(0, 200),
        priority:
          item.severity === "urgent" ? "urgent" : item.severity === "important" ? "high" : "normal",
        // Task managers leave it unassigned for triage; others own it themselves.
        assignee_id: can(ws, "tasks.manage") ? null : ws.user.id,
        source_type: "handover",
        source_id: item.id,
      })
      .select("id")
      .single();
    if (error) await throwDbError(error);
    // Link only if nobody else converted it meanwhile (and RLS allowed the update);
    // otherwise cancel the task just made (tasks are never deleted through the API),
    // so repeat clicks never leave duplicate open tasks.
    const { data: linked, error: linkError } = await supabase
      .from("handover_items")
      .update({ converted_task_id: task!.id })
      .eq("id", item.id)
      .eq("organisation_id", ws.organisation.id)
      .is("converted_task_id", null)
      .select("id");
    if (linkError || !linked?.length) {
      await supabase
        .from("tasks")
        .update({ status: "cancelled" })
        .eq("id", task!.id)
        .eq("organisation_id", ws.organisation.id);
      if (linkError) await throwDbError(linkError);
      return invalidInput();
    }
    return { message: t("convertedToTask") };
  });
}
