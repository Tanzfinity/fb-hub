"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { uuidSchema } from "./schemas";
import { getWorkspace } from "./tenancy";
import { listMyProperties, propertyCookie } from "./properties";

/** Saves the property the user is working in. Only properties they can use are accepted. */
export async function setCurrentProperty(formData: FormData) {
  const ws = await getWorkspace(String(formData.get("orgSlug") ?? ""));
  const id = uuidSchema.safeParse(formData.get("propertyId"));
  if (!id.success) return;
  const properties = await listMyProperties(ws);
  if (!properties.some((p) => p.id === id.data)) return;
  (await cookies()).set(propertyCookie(ws.organisation.id), id.data, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath(`/app/${ws.organisation.slug}`, "layout");
}
