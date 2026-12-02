"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type RequestAccessState = {
  status?: "sent" | "error";
  error?: "invalid" | "limit" | "generic";
  values?: Record<string, string>;
};

const schema = z.object({
  businessName: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  phone: z.string().trim().max(30).default(""),
  message: z.string().trim().max(1000).default(""),
});

/** Public: records a request for access. No account needed; rate limited in the database. */
export async function requestAccess(
  _: RequestAccessState,
  fd: FormData,
): Promise<RequestAccessState> {
  const values = {
    businessName: String(fd.get("businessName") ?? ""),
    contactName: String(fd.get("contactName") ?? ""),
    email: String(fd.get("email") ?? ""),
    phone: String(fd.get("phone") ?? ""),
    message: String(fd.get("message") ?? ""),
  };
  // Hidden field that people never fill in; bots often do.
  if (String(fd.get("website") ?? "") !== "") return { status: "sent" };
  const parsed = schema.safeParse(values);
  if (!parsed.success) return { status: "error", error: "invalid", values };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_access", {
    p_business_name: d.businessName,
    p_contact_name: d.contactName,
    p_email: d.email.toLowerCase(),
    p_phone: d.phone || null,
    p_message: d.message || null,
  });
  if (error) {
    if (error.code === "P0001") return { status: "error", error: "limit", values };
    console.error("[request-access] failed", { code: error.code });
    return { status: "error", error: "generic", values };
  }
  return { status: "sent" };
}
