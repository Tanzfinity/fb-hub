"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/core/auth";
import { acceptTermsSchema } from "@/core/schemas";
import { LEGAL_VERSION } from "@/legal/version";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils";

export type AcceptTermsState = { error?: "termsRequired" | "generic" };

/** Records that the signed-in person accepted the acceptable use policy (date and version). */
export async function acceptAcceptableUse(
  _prev: AcceptTermsState,
  formData: FormData,
): Promise<AcceptTermsState> {
  const next = safeNextPath(formData.get("next"));
  const user = await requireUser(`/account/terms?next=${encodeURIComponent(next)}`);
  if (user.isAnonymous) redirect(next);

  const parsed = acceptTermsSchema.safeParse({ acceptTerms: formData.get("acceptTerms") });
  if (!parsed.success) return { error: "termsRequired" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_legal_documents", {
    p_documents: ["acceptable-use-policy"],
    p_version: LEGAL_VERSION,
  });
  if (error) {
    console.error("[legal] accept_legal_documents failed", { code: error.code });
    return { error: "generic" };
  }
  redirect(next);
}
