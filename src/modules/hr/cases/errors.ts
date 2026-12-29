import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { ActionError, throwDbError, type Translate } from "@/core/server-action";

/** "Not found." has one answer for everybody it isn't for, and leaves no line in the app's error log. */
export async function throwCaseError(error: PostgrestError, t: Translate): Promise<never> {
  if (error.code === "P0002") throw new ActionError(t("gone"));
  return throwDbError(error);
}
