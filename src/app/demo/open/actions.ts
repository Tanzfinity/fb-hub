"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signUpSchema, toFieldErrors, type FieldErrors } from "@/core/schemas";
import { createClient } from "@/lib/supabase/server";
import { DEMO_LINK_COOKIE, DEMO_LINK_PATH, secretFrom } from "./link";

/** The secret is never logged, nor put in an address, a title or an error. The database checks it at every step. */
const secret = async () => (await cookies()).get(DEMO_LINK_COOKIE)?.value ?? "";

/** Keeps the secret of the link that was opened for the pages under /demo. */
export async function keepLink(value: string): Promise<void> {
  const token = secretFrom(String(value));
  if (!token) return;
  (await cookies()).set(DEMO_LINK_COOKIE, token, {
    path: "/demo",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24,
  });
}

/** The sign-in of a copy of the sample business, for whoever holds its link. */
export async function openSample(): Promise<{
  email: string;
  password: string;
  slug: string;
} | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("demo_open_sample", { p_token: await secret() });
  if (error) {
    console.error("[demo] sample not opened", { code: error.code });
    return null;
  }
  return data as { email: string; password: string; slug: string };
}

export type AccountState = {
  error?: "busy";
  fieldErrors?: FieldErrors;
  values?: { fullName: string };
  /** Made: the browser signs in with it and the password that was typed. */
  email?: string;
};

/** The contact's own account, with the password they choose. */
export async function makeAccount(_: AccountState, fd: FormData): Promise<AccountState> {
  const values = { fullName: String(fd.get("fullName") ?? "").slice(0, 120) };
  const parsed = signUpSchema
    .pick({ fullName: true, password: true })
    .safeParse({ fullName: fd.get("fullName"), password: fd.get("password") });
  if (!parsed.success) return { fieldErrors: toFieldErrors(parsed.error), values };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("demo_make_account", {
    p_token: await secret(),
    p_name: parsed.data.fullName,
    p_password: parsed.data.password,
  });
  // Ended or replaced meanwhile, or the account was made in another tab: the page says which.
  if (error?.code === "P0002" || error?.hint === "has_account") redirect(DEMO_LINK_PATH);
  if (error || !data) {
    console.error("[demo] account not made", { code: error?.code });
    return { error: "busy", values };
  }
  return { email: data, values };
}

/** Ties the demo to the signed-in person and says where to go: their workspace, or its set-up. */
export async function openOwn(): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("demo_claim", { p_token: await secret() });
  if (error) {
    console.error("[demo] own demo not opened", { code: error.code });
    return null;
  }
  return data ? `/app/${data}` : "/onboarding";
}

/** Signs whoever is signed in out of this device only, then asks for the right account. */
export async function signInForDemo(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect(`/sign-in?next=${encodeURIComponent(DEMO_LINK_PATH)}`);
}
