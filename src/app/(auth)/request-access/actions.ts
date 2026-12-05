"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { AccessChallenge } from "@/lib/proof-of-work";

export type RequestAccessState = {
  status?: "sent" | "error";
  error?: "invalid" | "limit" | "generic" | "check";
  values?: Record<string, string>;
  /** A fresh challenge when the last one was refused (expired or already used). */
  challenge?: AccessChallenge;
};

const schema = z.object({
  businessName: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  phone: z.string().trim().max(30).default(""),
  message: z.string().trim().max(1000).default(""),
  challenge: z.string().max(100),
  signature: z.string().max(100),
  solution: z.string().regex(/^[0-9]{1,12}$/),
});

/** A signed challenge for the form (see proof-of-work.ts). Null if it could not be made. */
export async function newAccessChallenge(): Promise<AccessChallenge | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("access_challenge");
  if (error || !data) return null;
  return data as AccessChallenge;
}

/** Public: records a request for access. No account needed; checked and rate limited in the database. */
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
  const parsed = schema.safeParse({
    ...values,
    challenge: String(fd.get("challenge") ?? ""),
    signature: String(fd.get("signature") ?? ""),
    solution: String(fd.get("solution") ?? ""),
  });
  if (!parsed.success) {
    const bad = new Set(parsed.error.issues.map((i) => String(i.path[0])));
    const checkOnly = ["challenge", "signature", "solution"].some((k) => bad.has(k));
    return { status: "error", error: checkOnly ? "check" : "invalid", values };
  }
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_access", {
    p_business_name: d.businessName,
    p_contact_name: d.contactName,
    p_email: d.email.toLowerCase(),
    p_phone: d.phone || null,
    p_message: d.message || null,
    p_challenge: d.challenge,
    p_signature: d.signature,
    p_solution: d.solution,
  });
  if (error) {
    if (error.code === "P0001") return { status: "error", error: "limit", values };
    if (error.code === "22023") {
      // Expired, used or wrong: give the page a new challenge to work on.
      return {
        status: "error",
        error: "check",
        values,
        challenge: (await newAccessChallenge()) ?? undefined,
      };
    }
    console.error("[request-access] failed", { code: error.code });
    return { status: "error", error: "generic", values };
  }
  return { status: "sent" };
}
