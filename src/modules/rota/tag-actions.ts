"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { DEPARTMENT_COLOURS } from "@/core/department-colours";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";

/**
 * Staff tags for planning the rota ("Key holder", "Cocktail trained" …). Rota
 * managers only; RLS limits tagging to the people each manager plans for.
 */

const MANAGE = {
  namespace: "rota",
  module: "rota" as const,
  permissions: ["rota.manage" as const],
};

const tagSchema = z.object({
  name: z.string().trim().min(1).max(40),
  colour: z.enum(DEPARTMENT_COLOURS),
});

export async function createTag(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = tagSchema.safeParse({ name: fd.get("name"), colour: fd.get("colour") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase
      .from("rota_tags")
      .insert({ organisation_id: ws.organisation.id, ...parsed.data });
    if (error?.code === "23505") throw new ActionError(t("tags.errors.duplicate"));
    if (error) await throwDbError(error);
    return { message: t("tags.created") };
  });
}

export async function deleteTag(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const id = z.uuid().safeParse(fd.get("tagId"));
    if (!id.success) return invalidInput();
    const { data: gone, error } = await supabase
      .from("rota_tags")
      .delete()
      .eq("id", id.data)
      .eq("organisation_id", ws.organisation.id)
      .select("id");
    if (error) await throwDbError(error);
    // The rules leave out tags worn in other teams: nothing deleted is a refusal.
    if (!gone?.length) throw new ActionError(t("tags.errors.shared"));
    return { message: t("tags.deleted") };
  });
}

/** Sets one person's tags to exactly the ticked ones. */
export async function setPersonTags(_: ActionResult, fd: FormData) {
  return runAction(fd, MANAGE, async ({ ws, supabase, t }) => {
    const parsed = z
      .object({ membershipId: z.uuid(), tagIds: z.array(z.uuid()).max(50) })
      .safeParse({ membershipId: fd.get("membershipId"), tagIds: fd.getAll("tagId") });
    if (!parsed.success) return invalidInput();
    const { membershipId, tagIds } = parsed.data;
    const org = ws.organisation.id;
    const { data: now, error: readError } = await supabase
      .from("rota_tag_members")
      .select("tag_id")
      .eq("organisation_id", org)
      .eq("membership_id", membershipId);
    if (readError) await throwDbError(readError);
    const had = new Set((now ?? []).map((r) => r.tag_id));
    const want = new Set(tagIds);
    const remove = [...had].filter((id) => !want.has(id));
    const add = [...want].filter((id) => !had.has(id));
    if (remove.length) {
      const { error } = await supabase
        .from("rota_tag_members")
        .delete()
        .eq("organisation_id", org)
        .eq("membership_id", membershipId)
        .in("tag_id", remove);
      if (error) await throwDbError(error);
    }
    if (add.length) {
      const { error } = await supabase
        .from("rota_tag_members")
        .insert(
          add.map((tag_id) => ({ organisation_id: org, tag_id, membership_id: membershipId })),
        );
      if (error) await throwDbError(error);
    }
    return { message: t("tags.saved") };
  });
}
