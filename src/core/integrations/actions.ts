"use server";

// Server actions for Settings → Integrations → Connections. Each one goes through runAction
// (authenticate → organisation → integrations.manage → Zod → database), and the database
// checks the caller again (private.require_integration_connection). Settings are refused when
// anything looks like a secret, before the database does (review N2). Storing a credential and
// deleting a connection need a two-step sign-in (aal2): checked here first, so the person gets
// the reason without a database call, and the database's own refusal gets the same words.
import "server-only";
import { z } from "zod";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ActionResult } from "@/core/action-result";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type Translate,
} from "@/core/server-action";
import type { Json } from "@/lib/supabase/database.types";
import { integrationRegistry } from "./index";
import { checkConnectionSettings } from "./registry";
import { twoStepOk } from "@/core/two-step";

const OPTIONS: Parameters<typeof runAction>[1] = {
  namespace: "integrationSettings",
  permissions: ["integrations.manage"],
};

const settingsForm = z.object({
  locationId: z.union([z.literal(""), z.uuid()]),
  provider: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
  config: z.string().max(8192),
});
const connectionForm = z.object({ connectionId: z.uuid() });

/** Database refusals with their own wording; everything else goes to throwDbError. */
async function connectionDbError(
  error: PostgrestError,
  t: Translate,
  opts: { mfa?: boolean } = {},
): Promise<never> {
  if (error.hint === "integration_provider_off") throw new ActionError(t("errors.providerOff"));
  if (error.hint === "integration_rate_limited") throw new ActionError(t("errors.rateLimited"));
  if (error.hint === "integration_platform_off") throw new ActionError(t("errors.platformOff"));
  // aal2 actions: the session's level can change between the page and the call
  if (opts.mfa && error.code === "42501") throw new ActionError(t("errors.needsMfa"));
  return throwDbError(error);
}

/** Save (or change) a connection's settings: authenticate → organisation → permission → check → save. */
export async function saveIntegrationSettings(
  _: ActionResult,
  fd: FormData,
): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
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
  });
}

/** Switch a connection on ("active") or pause it ("disabled"). */
export async function setIntegrationStatus(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = connectionForm
      .extend({ status: z.enum(["active", "disabled"]) })
      .safeParse({ connectionId: fd.get("connectionId"), status: fd.get("status") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("integration_set_status", {
      p_connection: parsed.data.connectionId,
      p_status: parsed.data.status,
    });
    if (error) await connectionDbError(error, t);
    return { message: t(parsed.data.status === "active" ? "switchedOn" : "paused") };
  });
}

/** Store (or replace) a connection's credential in Vault. Needs two-step sign-in. */
export async function setIntegrationCredential(
  _: ActionResult,
  fd: FormData,
): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = connectionForm
      .extend({ credential: z.string().min(1).max(4000) })
      .safeParse({ connectionId: fd.get("connectionId"), credential: fd.get("credential") });
    if (!parsed.success) return invalidInput();
    if (!twoStepOk(ws)) throw new ActionError(t("errors.needsMfa"));
    const { error } = await supabase.rpc("integration_set_credential", {
      p_connection: parsed.data.connectionId,
      p_secret: parsed.data.credential,
    });
    if (error) await connectionDbError(error, t, { mfa: true });
    return { message: t("credentialSaved") };
  });
}

/** Remove a connection, its stored secrets and its history. Needs two-step sign-in. */
export async function deleteIntegrationConnection(
  _: ActionResult,
  fd: FormData,
): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ ws, supabase, t }) => {
    const parsed = connectionForm.safeParse({ connectionId: fd.get("connectionId") });
    if (!parsed.success) return invalidInput();
    if (!twoStepOk(ws)) throw new ActionError(t("errors.needsMfa"));
    const { error } = await supabase.rpc("integration_delete_connection", {
      p_connection: parsed.data.connectionId,
    });
    if (error) await connectionDbError(error, t, { mfa: true });
    return { message: t("deleted") };
  });
}

/**
 * Sync now: queues a run, which the database also puts on the job queue for the worker
 * (20261209410000). At most once a minute per connection.
 */
export async function requestIntegrationSync(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(fd, OPTIONS, async ({ supabase, t }) => {
    const parsed = connectionForm.safeParse({ connectionId: fd.get("connectionId") });
    if (!parsed.success) return invalidInput();
    const { error } = await supabase.rpc("integration_request_sync", {
      p_connection: parsed.data.connectionId,
    });
    if (error) await connectionDbError(error, t);
    return { message: t("syncQueued") };
  });
}
