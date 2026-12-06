"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { SLUG_PATTERN } from "./schemas";
import { getWorkspace } from "./tenancy";
import { listMyProperties, propertyCookie, propertyScopeCookie } from "./properties";
import { ALL_PROPERTIES, parsePropertyChoice } from "./property-scope";

const cookieOptions = {
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 365,
};

/**
 * Saves the property the user is working in, or "All properties" for the
 * overview. Only properties they can use, or the literal `all`, are accepted.
 * Choosing one property clears "All properties".
 */
export async function setCurrentProperty(formData: FormData) {
  const slug = String(formData.get("orgSlug") ?? "");
  if (!SLUG_PATTERN.test(slug)) return;
  const ws = await getWorkspace(slug);
  const properties = await listMyProperties(ws);
  const choice = parsePropertyChoice(
    formData.get("propertyId"),
    properties.map((p) => p.id),
  );
  if (!choice) return;
  const jar = await cookies();
  if (choice.kind === "all") {
    if (properties.length < 2) return;
    jar.set(propertyScopeCookie(ws.organisation.id), ALL_PROPERTIES, cookieOptions);
  } else {
    jar.set(propertyCookie(ws.organisation.id), choice.id, cookieOptions);
    jar.delete(propertyScopeCookie(ws.organisation.id));
  }
  revalidatePath(`/app/${ws.organisation.slug}`, "layout");
}
