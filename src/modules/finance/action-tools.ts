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
import { PAGE_IS_OLD } from "./links";
import { HIDDEN_REASONS } from "./statement";
import { twoStepOk } from "@/core/two-step";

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
      if (!twoStepOk(ctx.ws)) throw new ActionError(ctx.t("errors.twoStep"));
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
  if (error.code === "22023")
    throw new ActionError(error.message, {
      data: /you opened the page/.test(error.message) ? PAGE_IS_OLD : undefined,
    });
  if (error.code === "55P03") throw new ActionError(t("errors.busy"), { retry: true });
  return throwDbError(error);
}

/** Closing a month, or giving out its wages, would hide them for good: nothing has changed, and the form asks. See AskHidden. */
export type AskHidden = { hidden: string; warning: string };
export function staysHidden(error: PostgrestError, t: Translate): ActionResult | null {
  const [, says, how, reason] =
    /^wages_hidden:((hidden|partly) ([a-z_]+))$/.exec(error.details ?? "") ?? [];
  if (!says) return null;
  const warning = [
    t(`pl.close.ask.${how}`),
    (HIDDEN_REASONS as readonly string[]).includes(reason) && t(`hidden.${reason}`),
    t("pl.close.ask.nothing"),
  ]
    .filter(Boolean)
    .join(" ");
  // Its own place in the form, not the red box of an error; and not runAction's "Saved".
  return {
    status: "error",
    message: undefined,
    data: { hidden: says, warning } satisfies AskHidden,
  };
}
