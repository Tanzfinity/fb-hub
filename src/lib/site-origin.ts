import "server-only";
import { headers } from "next/headers";
import { publicEnv } from "@/lib/env";
import { originFrom } from "@/lib/origin-from";

/** The address the manager is on now, for links shown on screen (see originFrom). */
export async function siteOrigin(): Promise<string> {
  return originFrom(await headers(), publicEnv.NEXT_PUBLIC_SITE_URL);
}
