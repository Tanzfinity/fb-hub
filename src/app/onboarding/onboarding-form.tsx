"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Label } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/feedback";
import { SubmitButton } from "@/components/forms/submit-button";
import Link from "@/components/ui/link";
import { legalPaths } from "@/legal/links";
import { BUSINESS_TYPES } from "@/core/modules";
import { slugify } from "@/lib/utils";
import { createOrganisation, type OnboardingState } from "./actions";

/** `business`: the name that a demo was made for, to start with. */
export function OnboardingForm({ business = "" }: { business?: string }) {
  const t = useTranslations("onboarding");
  const tv = useTranslations("validation");
  const tb = useTranslations("businessTypes");
  const tc = useTranslations("common");
  const {
    state,
    formAction: action,
    formRef,
  } = useKeptForm<OnboardingState>(createOrganisation, {});
  const [name, setName] = useState(business);
  const [slug, setSlug] = useState(slugify(business));
  const [slugEdited, setSlugEdited] = useState(false);

  const slugError = state.fieldErrors?.slug;
  const slugMessage =
    slugError === "slugTaken" || slugError === "slugReserved"
      ? t(`errors.${slugError}`)
      : slugError && tv(slugError);

  return (
    <Card>
      <CardHeader>
        <CardTitle
          as="h1"
          className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]"
        >
          {t("title")}
        </CardTitle>
        <CardDescription>{t("subtitle")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form ref={formRef} action={action} className="flex flex-col gap-6" noValidate>
          {state.error ? <Alert tone="danger">{t(`errors.${state.error}`)}</Alert> : null}

          <Field
            id="name"
            label={t("orgName")}
            error={state.fieldErrors?.name && tv(state.fieldErrors.name)}
          >
            <Input
              name="name"
              required
              maxLength={120}
              placeholder={t("orgNamePlaceholder")}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugEdited) setSlug(slugify(e.target.value));
              }}
            />
          </Field>

          <Field id="slug" label={t("slug")} hint={t("slugHelp")} error={slugMessage || undefined}>
            <Input
              name="slug"
              required
              maxLength={48}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value.toLowerCase());
              }}
            />
          </Field>

          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-medium">{t("businessTypes")}</legend>
            <p className="text-muted-foreground -mt-1 text-sm">{t("businessTypesHelp")}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BUSINESS_TYPES.map((type) => (
                <label
                  key={type}
                  className="group border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border px-3 has-focus-visible:outline-2"
                >
                  <input
                    type="checkbox"
                    name="businessTypes"
                    value={type}
                    defaultChecked={state.values?.businessTypes.includes(type)}
                    className="peer sr-only"
                  />
                  <span className="border-input peer-checked:border-primary peer-checked:bg-primary flex size-5 items-center justify-center rounded-[6px] border">
                    <Check
                      className="text-primary-foreground size-3.5 opacity-0 group-has-checked:opacity-100"
                      aria-hidden
                    />
                  </span>
                  <span className="text-sm">{tb(type)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-2">
            <Label htmlFor="firstLocationName">
              {t("firstLocation")}
              <span className="text-muted-foreground ml-1 font-normal">({tc("optional")})</span>
            </Label>
            <Input
              id="firstLocationName"
              name="firstLocationName"
              maxLength={120}
              defaultValue={state.values?.firstLocationName}
              aria-describedby="firstLocationName-hint"
            />
            <p id="firstLocationName-hint" className="text-muted-foreground text-sm">
              {t("firstLocationHelp")}
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-start gap-3">
              <input
                id="acceptTerms"
                name="acceptTerms"
                type="checkbox"
                required
                className="accent-primary mt-0.5 size-5 shrink-0"
                aria-invalid={state.fieldErrors?.acceptTerms ? true : undefined}
                aria-describedby={
                  state.fieldErrors?.acceptTerms
                    ? "acceptTerms-hint acceptTerms-error"
                    : "acceptTerms-hint"
                }
              />
              <div className="flex flex-col gap-0.5 text-sm">
                <label htmlFor="acceptTerms" className="font-medium">
                  {t.rich("acceptTerms", {
                    terms: (chunks) => (
                      <Link
                        href={legalPaths.terms}
                        target="_blank"
                        className="text-primary underline underline-offset-2"
                      >
                        {chunks}
                      </Link>
                    ),
                    dpa: (chunks) => (
                      <Link
                        href={legalPaths.dpa}
                        target="_blank"
                        className="text-primary underline underline-offset-2"
                      >
                        {chunks}
                      </Link>
                    ),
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
                <p id="acceptTerms-hint" className="text-muted-foreground">
                  {t.rich("acceptTermsHint", {
                    privacy: (chunks) => (
                      <Link
                        href={legalPaths.privacy}
                        target="_blank"
                        className="text-primary underline underline-offset-2"
                      >
                        {chunks}
                      </Link>
                    ),
                  })}
                </p>
              </div>
            </div>
            {state.fieldErrors?.acceptTerms ? (
              <p id="acceptTerms-error" className="text-danger text-sm" role="alert">
                {t("errors.termsRequired")}
              </p>
            ) : null}
          </div>

          <SubmitButton>{t("submit")}</SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}
