"use server";

// Server actions for the integration framework. There is no settings screen yet; this is the
// one place a connection's non-secret settings are saved from the app, and it refuses
// anything that looks like a secret before the database does (review N2).
import "server-only";
import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import { integrationRegistry } from "./index";
import { checkConnectionSettings } from "./registry";

const settingsForm = z.object({
  locationId: z.union([z.literal(""), z.uuid()]),
  provider: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
  config: z.string().max(8192),
});

/** Save (or change) a connection's settings: authenticate → organisation → permission → check → save. */
export async function saveIntegrationSettings(
  _: ActionResult,
  fd: FormData,
): Promise<ActionResult> {
  return runAction(
    fd,
    { namespace: "integrationSettings", permissions: ["integrations.manage"] },
    async ({ ws, supabase, t }) => {
      const parsed = settingsForm.safeParse({
        locationId: fd.get("locationId") ?? "",
        provider: fd.get("provider"),
        config: fd.get("config") ?? "{}",
      });
      if (!parsed.success) return invalidInput();
      let raw: unknown;
      try {
        raw = JSON.parse(parsed.data.config || "{}");
      } catch {
        return invalidInput();
      }
      const check = checkConnectionSettings(integrationRegistry, parsed.data.provider, raw);
      if (!check.ok) throw new ActionError(t(`errors.${check.reason}`));
      const { error } = await supabase.rpc("integration_save_connection", {
        p_org: ws.organisation.id,
        p_location: parsed.data.locationId || null,
        p_provider: parsed.data.provider,
        p_config: check.config as Json,
      });
      if (error) await throwDbError(error);
      return { message: t("saved") };
    },
  );
}
