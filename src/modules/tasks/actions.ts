"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { canOpenDepartment } from "@/core/department-access";
import { can } from "@/core/tenancy";
import { uuidSchema } from "@/core/schemas";
import { londonLocalToIso } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";

const NS = "tasks";

const taskSchema = z.object({
  title: z.string().trim().min(2, "title").max(200, "title"),
  description: z.string().trim().max(2000).default(""),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  dueAt: z.string().default(""),
  assignee: z.string().default(""),
  // "" (any property), "loc:<locationId>" or "dept:<departmentId>".
  place: z
    .string()
    .regex(/^$|^(loc|dept):[0-9a-f-]{36}$/)
    .default(""),
  recurrence: z.enum(["none", "daily", "weekly"]).default("none"),
});

export async function createTask(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "tasks" },
    async ({ ws, supabase, t, base }) => {
      const parsed = taskSchema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) throw new ActionError(t("errors.title"));
      const d = parsed.data;

      const dueAt = d.dueAt ? londonLocalToIso(d.dueAt) : null;
      if (d.dueAt && !dueAt) throw new ActionError(t("errors.due"));
      if (d.recurrence !== "none" && !dueAt) throw new ActionError(t("errors.recurrenceNeedsDue"));

      // Without tasks.manage you can only create tasks for yourself.
      let assigneeId: string | null = ws.user.id;
      let roleId: string | null = null;
      if (can(ws, "tasks.manage")) {
        const [kind, id] = d.assignee.split(":");
        if (kind === "user" && uuidSchema.safeParse(id).success) assigneeId = id;
        else if (kind === "role" && uuidSchema.safeParse(id).success) {
          assigneeId = null;
          roleId = id;
        } else if (d.assignee === "") assigneeId = null;
        else return invalidInput();
      }

      let locationId: string | null = null;
      let departmentId: string | null = null;
      const [placeKind, placeId] = d.place.split(":");
      if (placeKind === "loc") locationId = placeId;
      if (placeKind === "dept") {
        const { data: dept } = await loaded(
          supabase
            .from("departments")
            .select("id, location_id")
            .eq("id", placeId)
            .eq("organisation_id", ws.organisation.id)
            .maybeSingle(),
        );
        if (!dept) return invalidInput();
        if (!canOpenDepartment(ws, dept)) throw new ActionError(t("errors.department"));
        departmentId = dept.id;
        locationId = dept.location_id;
      }

      const { data, error } = await supabase
        .from("tasks")
        .insert({
          organisation_id: ws.organisation.id,
          location_id: locationId,
          department_id: departmentId,
          title: d.title,
          description: d.description || null,
          priority: d.priority,
          due_at: dueAt,
          assignee_id: assigneeId,
          assigned_role_id: roleId,
          recurrence: d.recurrence,
        })
        .select("id")
        .single();
      if (error) await throwDbError(error);
      destination = `${base}/tasks/${data!.id}`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function setTaskStatus(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "tasks" }, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("taskId"));
    const status = z.enum(["open", "done", "cancelled"]).safeParse(fd.get("status"));
    if (!id.success || !status.success) return invalidInput();
    const { data, error } = await supabase
      .from("tasks")
      .update({ status: status.data })
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id, recurrence");
    if (error) await throwDbError(error);
    if (!data?.length) return invalidInput();
    if (status.data === "done") {
      return {
        message: data[0].recurrence !== "none" ? t("doneRecurring") : t("done"),
      };
    }
    return { message: status.data === "cancelled" ? t("cancelled") : t("reopened") };
  });
}

export async function addTaskComment(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "tasks" }, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("taskId"));
    const body = String(fd.get("body") ?? "").trim();
    if (!id.success) return invalidInput();
    if (body.length < 1 || body.length > 2000) throw new ActionError(t("errors.comment"));
    const { error } = await supabase
      .from("task_comments")
      .insert({ organisation_id: ws.organisation.id, task_id: id.data, body });
    if (error) await throwDbError(error);
    return { message: t("commentAdded") };
  });
}
