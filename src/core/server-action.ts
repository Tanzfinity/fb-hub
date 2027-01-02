import "server-only";
import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import type { PostgrestError } from "@supabase/supabase-js";
import { getLogger, logger, newRequestId, withLogger } from "@/lib/log";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "./action-result";
import type { ModuleKey } from "./modules";
import { ForbiddenError, type PermissionKey } from "./permissions";
import { getWorkspace, requirePermission, type Workspace } from "./tenancy";

export type Supabase = Awaited<ReturnType<typeof createClient>>;
export type Translate = (key: string, values?: Record<string, string | number | Date>) => string;

export type ActionContext = {
  ws: Workspace;
  supabase: Supabase;
  /** Translator for the action's own namespace. */
  t: Translate;
  /** /app/{slug} */
  base: string;
};

/** A user-facing error. Its message is shown as-is. */
export class ActionError extends Error {
  /** True when the failure may pass (a timeout or lost connection), so a queued record should be kept. */
  readonly retry: boolean;
  /** For the form: what kind of refusal it is, when it can do something about it. */
  readonly data?: string;
  constructor(message: string, options?: { retry?: boolean; data?: string }) {
    super(message);
    this.retry = options?.retry ?? false;
    this.data = options?.data;
  }
}

/**
 * The single entry point for module server actions:
 * authenticate → resolve organisation from the URL slug → module switched on →
 * permissions → run (validate with Zod inside) → revalidate. RLS enforces the
 * same rules again in the database.
 */
export async function runAction(
  formData: FormData | { orgSlug: string },
  options: {
    namespace: string;
    permissions?: PermissionKey[];
    module?: ModuleKey;
    /** Set false for actions that only read (nothing to refresh). */
    revalidate?: boolean;
  },
  fn: (ctx: ActionContext) => Promise<ActionResult | void>,
): Promise<ActionResult> {
  const common = (await getTranslations("actions")) as unknown as Translate;
  const t = (await getTranslations(options.namespace as never)) as unknown as Translate;
  const slug =
    formData instanceof FormData ? String(formData.get("orgSlug") ?? "") : formData.orgSlug;
  // Failures are logged with ids only, never the action's input values.
  let log = logger.child({
    requestId: newRequestId(),
    orgSlug: slug,
    action: options.namespace,
    module: options.module,
  });
  try {
    const ws = await getWorkspace(slug);
    log = log.child({ organisationId: ws.organisation.id });
    if (options.module && !ws.enabledModules.has(options.module)) {
      throw new ActionError(common("moduleOff"));
    }
    (options.permissions ?? []).forEach((p) => requirePermission(ws, p));
    const supabase = await createClient();
    const base = `/app/${ws.organisation.slug}`;
    const result = await withLogger(log, () => fn({ ws, supabase, t, base }));
    if (options.revalidate !== false) revalidatePath(base, "layout");
    return { status: "success", message: common("saved"), ...result, at: Date.now() };
  } catch (error) {
    if (isNextControlFlow(error)) throw error;
    if (error instanceof ForbiddenError) {
      log.warn("action.forbidden", { permissions: options.permissions });
      return { status: "error", message: common("forbidden"), at: Date.now() };
    }
    if (error instanceof ActionError) {
      log.debug("action.rejected");
      return {
        status: "error",
        message: error.message,
        ...(error.retry ? { retry: true } : {}),
        ...(error.data ? { data: error.data } : {}),
        at: Date.now(),
      };
    }
    log.error("action.failed", { error });
    return { status: "error", message: common("generic"), retry: true, at: Date.now() };
  }
}

export function isNextControlFlow(error: unknown) {
  const digest = (error as { digest?: unknown })?.digest;
  return typeof digest === "string" && (digest.startsWith("NEXT_") || digest.includes("REDIRECT"));
}

/** Converts a database error into a user-facing ActionError. */
export async function throwDbError(error: PostgrestError): Promise<never> {
  const common = (await getTranslations("actions")) as unknown as Translate;
  // P0001: messages raised by our own triggers/functions, written for end users.
  if (error.code === "P0001") throw new ActionError(error.message);
  if (error.code === "23505") throw new ActionError(common("duplicate"));
  if (error.code === "42501") throw new ActionError(common("forbidden"));
  if (error.code === "23514" || error.code === "22P02") throw new ActionError(common("invalid"));
  getLogger().error("action.db_error", { code: error.code });
  throw new ActionError(common("generic"), { retry: true });
}

export async function invalidInput(): Promise<never> {
  const common = (await getTranslations("actions")) as unknown as Translate;
  throw new ActionError(common("invalid"));
}
