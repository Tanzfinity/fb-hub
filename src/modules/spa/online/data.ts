import "server-only";
import { cache } from "react";
import { visitorClient } from "@/core/visitor/client";
import { slugSchema } from "@/core/visitor/schemas";
import type { PublicMenu } from "./types";

/** Null when the spa is not taking online bookings (the reason is never given away). */
export const publicMenu = cache(async (slug: string): Promise<PublicMenu | null> => {
  if (!slugSchema.safeParse(slug).success) return null;
  const { data, error } = await visitorClient().rpc("spa_public_menu", { p_slug: slug });
  if (error) throw new Error(`spa_public_menu failed (${error.code})`);
  return data as PublicMenu | null;
});
