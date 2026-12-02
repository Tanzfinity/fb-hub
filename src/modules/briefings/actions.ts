"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { uuidSchema } from "@/core/schemas";

const NS = "briefings";

const emptyToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

const briefingSchema = z.object({
  locationId: z.preprocess(emptyToNull, z.uuid().nullable()),
  departmentId: z.preprocess(emptyToNull, z.uuid().nullable()),
  briefingDate: z.iso.date(),
  title: z.string().trim().min(3, "title").max(120, "title"),
  body: z.string().trim().min(1, "body").max(4000, "body"),
  requiresAck: z.boolean(),
});

export async function publishBriefing(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "briefings", permissions: ["briefings.publish"] },
    async ({ ws, supabase, t, base }) => {
      const parsed = briefingSchema.safeParse({
        locationId: fd.get("locationId"),
        departmentId: fd.get("departmentId"),
        briefingDate: fd.get("briefingDate"),
        title: fd.get("title"),
        body: fd.get("body"),
        requiresAck: fd.get("requiresAck") === "on",
      });
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        throw new ActionError(
          field === "title"
            ? t("errors.title")
            : field === "body"
              ? t("errors.body")
              : t("errors.generic"),
        );
      }
      const d = parsed.data;
      const { data, error } = await supabase
        .from("briefings")
        .insert({
          organisation_id: ws.organisation.id,
          location_id: d.locationId,
          department_id: d.locationId ? d.departmentId : null,
          briefing_date: d.briefingDate,
          title: d.title,
          body: d.body,
          requires_ack: d.requiresAck,
        })
        .select("id")
        .single();
      if (error) await throwDbError(error);
      destination = `${base}/briefings/${data!.id}?published=1`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}

export async function acknowledgeBriefing(_: ActionResult, fd: FormData) {
  return runAction(fd, { namespace: NS, module: "briefings" }, async ({ ws, supabase, t }) => {
    const id = uuidSchema.safeParse(fd.get("briefingId"));
    if (!id.success) return invalidInput();
    const { error } = await supabase
      .from("briefing_acknowledgements")
      .insert({ organisation_id: ws.organisation.id, briefing_id: id.data });
    // Already acknowledged (e.g. a double tap) counts as done.
    if (error && error.code !== "23505") await throwDbError(error);
    return { message: t("acknowledged") };
  });
}

export async function archiveBriefing(_: ActionResult, fd: FormData) {
  let destination: string | null = null;
  const result = await runAction(
    fd,
    { namespace: NS, module: "briefings", permissions: ["briefings.publish"] },
    async ({ ws, supabase, base }) => {
      const id = uuidSchema.safeParse(fd.get("briefingId"));
      if (!id.success) return invalidInput();
      const { data, error } = await supabase
        .from("briefings")
        .update({ archived_at: new Date().toISOString() })
        .eq("id", id.data)
        .eq("organisation_id", ws.organisation.id)
        .select("id");
      if (error) await throwDbError(error);
      if (!data?.length) return invalidInput();
      destination = `${base}/briefings`;
    },
  );
  if (destination && result.status === "success") redirect(destination);
  return result;
}
