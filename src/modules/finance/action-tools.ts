import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import type { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import type { PermissionKey } from "@/core/permissions";
import {
  ActionError,
  invalidInput,
  runAction,
  throwDbError,
  type ActionContext,
  type Translate,
} from "@/core/server-action";

/** Every Finance action: module, permission, two-step sign-in, Zod, then one public.fin_* function. */
export function finance(
  fd: FormData,
  permission: PermissionKey | PermissionKey[],
  fn: (ctx: ActionContext) => Promise<ActionResult | void>,
  /** False for an action that only reads. */
  revalidate = true,
) {
  return runAction(
    fd,
    { namespace: "finance", module: "finance", permissions: [permission].flat(), revalidate },
    async (ctx) => {
      if (ctx.ws.user.aal !== "aal2") throw new ActionError(ctx.t("errors.twoStep"));
      return fn(ctx);
    },
  );
}

/** The form's fields; on a failure, the words for the part to correct. */
export async function read<T extends z.ZodType>(fd: FormData, schema: T, t: Translate) {
  const parsed = schema.safeParse(Object.fromEntries(fd));
  if (parsed.success) return parsed.data as z.output<T>;
  const key = parsed.error.issues.map((i) => i.message).find((m) => /^[a-zA-Z]+$/.test(m));
  if (key) throw new ActionError(t(`errors.${key}`));
  return invalidInput();
}

/** 22023: the fin_* functions' own words, written for the person. 55P03: another save is running. */
export async function refuse(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "22023") throw new ActionError(error.message);
  if (error.code === "55P03") throw new ActionError(t("errors.busy"), { retry: true });
  return throwDbError(error);
}
