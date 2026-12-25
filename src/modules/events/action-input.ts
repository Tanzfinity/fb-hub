import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { ActionError, invalidInput, throwDbError } from "@/core/server-action";

/** What the document and invoice actions share: reading a form, and the database's answer. */

/** When what is on the page was saved; empty when there was nothing yet. */
export const seenSchema = z.preprocess(
  (v) => v || null,
  z.iso.datetime({ offset: true }).nullable(),
);

/** The database's own plain-English reason, where it gives one. */
export async function check(error: PostgrestError | null): Promise<void> {
  if (!error) return;
  if (error.code === "22023" || error.code === "42501") throw new ActionError(error.message);
  return throwDbError(error);
}
export async function read<T>(schema: z.ZodType<T>, value: unknown): Promise<T> {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : invalidInput();
}
export function json(value: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(value ?? ""));
  } catch {
    return null;
  }
}
