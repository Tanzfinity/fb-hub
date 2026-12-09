"use server";

import { z } from "zod";
import type { ActionResult } from "./action-result";
import { invalidInput, runAction, throwDbError } from "./server-action";
import { preferenceDocSchema, surfaceSchema } from "./workspace-prefs-core";

/** Version of the preference document shape; bump when it changes. */
const SCHEMA_VERSION = 1;

const saveSchema = z.object({ surface: surfaceSchema, doc: preferenceDocSchema });

/**
 * Saves the signed-in person's own preference for one surface (replacing any earlier one).
 * No permission or module is needed: it is their own layout, and it can only reorder or hide
 * items they are already allowed (applyPreference). The database writes only their own row.
 */
export async function savePreference(input: {
  orgSlug: string;
  surface: string;
  doc: unknown;
}): Promise<ActionResult> {
  return runAction(
    { orgSlug: input.orgSlug },
    { namespace: "actions" },
    async ({ ws, supabase }) => {
      const parsed = saveSchema.safeParse({ surface: input.surface, doc: input.doc });
      if (!parsed.success) await invalidInput();
      const { surface, doc } = parsed.data!;
      const { error } = await supabase.rpc("save_my_preference", {
        p_org: ws.organisation.id,
        p_surface: surface,
        p_doc: doc,
        p_schema_version: SCHEMA_VERSION,
      });
      if (error) await throwDbError(error);
    },
  );
}

/** Removes the person's own preference for a surface, so the business default applies again. */
export async function resetPreference(input: {
  orgSlug: string;
  surface: string;
}): Promise<ActionResult> {
  return runAction(
    { orgSlug: input.orgSlug },
    { namespace: "actions" },
    async ({ ws, supabase }) => {
      const parsed = surfaceSchema.safeParse(input.surface);
      if (!parsed.success) await invalidInput();
      const { error } = await supabase
        .from("member_preferences")
        .delete()
        .eq("membership_id", ws.membershipId)
        .eq("surface", parsed.data!);
      if (error) await throwDbError(error);
    },
  );
}
