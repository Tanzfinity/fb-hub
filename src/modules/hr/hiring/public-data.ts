import "server-only";
import { cache } from "react";
import { visitorClient } from "@/core/visitor/client";
import { slugSchema } from "@/core/visitor/schemas";
import type { PublicJobPage } from "./page-text";

/** Null when there is no such page or it is off: the visitor is never told which. */
export const publicJobPage = cache(async (slug: string): Promise<PublicJobPage | null> => {
  if (!slugSchema.safeParse(slug).success) return null;
  const { data, error } = await visitorClient().rpc("job_public_page", { p_slug: slug });
  if (error) throw new Error(`job_public_page failed (${error.code})`);
  return data as PublicJobPage | null;
});
