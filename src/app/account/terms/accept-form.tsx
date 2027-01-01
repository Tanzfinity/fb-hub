"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import Link from "@/components/ui/link";
import { legalPaths } from "@/legal/links";
import { acceptAcceptableUse, type AcceptTermsState } from "./actions";

export function AcceptForm({ next }: { next: string }) {
  const t = useTranslations("auth.acceptTerms");
  const {
    state,
    formAction: action,
    formRef,
  } = useKeptForm<AcceptTermsState>(acceptAcceptableUse, {});
  const invalid = state.error === "termsRequired";
  return (
    <form ref={formRef} action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="next" value={next} />
      {state.error && !invalid ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-3">
          <input
            id="acceptTerms"
            name="acceptTerms"
            type="checkbox"
            required
            className="accent-primary mt-0.5 size-5 shrink-0"
            aria-invalid={invalid ? true : undefined}
            aria-describedby={invalid ? "acceptTerms-error" : undefined}
          />
          <label htmlFor="acceptTerms" className="text-sm font-medium">
            {t.rich("checkbox", {
              aup: (chunks) => (
                <Link
                  href={legalPaths.acceptableUse}
                  target="_blank"
                  className="text-primary underline underline-offset-2"
                >
                  {chunks}
                </Link>
              ),
            })}
          </label>
        </div>
        {invalid ? (
          <p id="acceptTerms-error" className="text-danger text-sm" role="alert">
            {t("errors.termsRequired")}
          </p>
        ) : null}
      </div>
      <SubmitButton>{t("submit")}</SubmitButton>
    </form>
  );
}
