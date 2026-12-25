"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Field, Textarea } from "@/components/ui/form-controls";
import { DELIVERY_OUTCOMES, type DeliveryOutcome } from "../constants";

/** Delivery outcome; "What was wrong?" becomes required unless the delivery is accepted. */
export function OutcomeFields() {
  const t = useTranslations("foodSafety");
  const [outcome, setOutcome] = useState<DeliveryOutcome>("accepted");
  const needsIssue = outcome !== "accepted";
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t("deliveries.fields.outcome")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {DELIVERY_OUTCOMES.map((o) => (
            <label
              key={o}
              className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring relative flex min-h-11 cursor-pointer items-center justify-center rounded-md border-[1.5px] px-3 text-center text-sm font-medium has-focus-visible:outline-2"
            >
              <input
                data-controlled={outcome === o}
                type="radio"
                name="outcome"
                value={o}
                required
                checked={outcome === o}
                onChange={() => setOutcome(o)}
                className="sr-only"
              />
              {t(`outcomes.${o}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field
        id="delivery-issue"
        label={t("deliveries.fields.issue")}
        hint={t("deliveries.fields.issueHint")}
        optionalLabel={needsIssue ? undefined : t("deliveries.fields.issueOptional")}
      >
        <Textarea
          name="issue"
          rows={2}
          maxLength={500}
          required={needsIssue}
          minLength={needsIssue ? 3 : undefined}
        />
      </Field>
    </>
  );
}
