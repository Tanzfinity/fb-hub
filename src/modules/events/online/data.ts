import "server-only";
import { cache } from "react";
import { visitorClient } from "@/core/visitor/client";
import { slugSchema } from "@/core/visitor/schemas";
import type { PublicForm } from "./types";

/** Null when the property is not taking enquiries online (the reason is never given away). */
export const publicForm = cache(async (slug: string): Promise<PublicForm | null> => {
  if (!slugSchema.safeParse(slug).success) return null;
  const { data, error } = await visitorClient().rpc("ev_public_form", { p_slug: slug });
  if (error) throw new Error(`ev_public_form failed (${error.code})`);
  return data as PublicForm | null;
});
