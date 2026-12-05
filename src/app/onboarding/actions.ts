"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/core/auth";
import {
  acceptTermsSchema,
  createOrganisationSchema,
  toFieldErrors,
  type FieldErrors,
} from "@/core/schemas";
import { BUSINESS_DOCUMENTS, LEGAL_VERSION } from "@/legal/version";

export type OnboardingState = {
  error?: string;
  fieldErrors?: FieldErrors;
  /** Submitted values echoed back so the form keeps its content after an error. */
  values?: { businessTypes: string[]; firstLocationName: string };
};

export async function createOrganisation(
  _prev: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  await requireUser("/onboarding");

  const parsed = createOrganisationSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    businessTypes: formData.getAll("businessTypes"),
    firstLocationName: formData.get("firstLocationName") ?? "",
  });
  const values = {
    businessTypes: formData
      .getAll("businessTypes")
      .filter((v): v is string => typeof v === "string"),
    firstLocationName: String(formData.get("firstLocationName") ?? "").slice(0, 120),
  };
  const terms = acceptTermsSchema.safeParse({ acceptTerms: formData.get("acceptTerms") });
  if (!parsed.success || !terms.success) {
    return {
      fieldErrors: {
        ...(parsed.success ? {} : toFieldErrors(parsed.error)),
        ...(terms.success ? {} : toFieldErrors(terms.error)),
      },
      values,
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_organisation", {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_business_types: parsed.data.businessTypes,
    p_first_location_name: parsed.data.firstLocationName || undefined,
  });

  if (error || !data) {
    if (error?.code === "23505") return { fieldErrors: { slug: "slugTaken" }, values };
    if (error?.code === "54000") return { error: "limitReached", values };
    if (error?.code === "22023" && error.message.includes("reserved")) {
      return { fieldErrors: { slug: "slugReserved" }, values };
    }
    console.error("[onboarding] create_organisation failed", { code: error?.code });
    return { error: "generic", values };
  }

  // Record that the owner accepted the terms of service, the data processing agreement
  // and the acceptable use policy for the business (date and version). If this fails the
  // workspace still exists; the owner is asked to accept the acceptable use policy on
  // their first visit, and the failure is logged so the terms can be accepted again.
  const { error: termsError } = await supabase.rpc("accept_legal_documents", {
    p_documents: [...BUSINESS_DOCUMENTS],
    p_version: LEGAL_VERSION,
    p_organisation_id: data.id,
  });
  if (termsError) {
    console.error("[onboarding] accept_legal_documents failed", { code: termsError.code });
  }

  redirect(`/app/${data.slug}`);
}
