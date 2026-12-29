"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { saveLetter } from "../actions";
import { itemsFor, type ItemWhen, type LetterContent, type LetterKind } from "../content";

const GROUPS: { when: ItemWhen; tone: "peach" | "cream" }[] = [
  { when: "main", tone: "peach" },
  { when: "day_one", tone: "cream" },
  { when: "two_months", tone: "cream" },
  { when: "abroad", tone: "cream" },
];

/** The page to fill in. Nothing here is required but a title and the employer: what is empty is pointed out on the next page. */
export function LetterForm({
  orgSlug,
  membershipId,
  kind,
  content,
  letterId = "",
  seen = "",
  replaces = "",
}: {
  orgSlug: string;
  membershipId: string;
  kind: LetterKind;
  content: LetterContent;
  letterId?: string;
  seen?: string;
  replaces?: string;
}) {
  const t = useTranslations("hr.letters.form");
  const [parts, setParts] = useState(() => content.sections.map((s, i) => ({ ...s, id: i })));
  const specs = itemsFor(kind);
  const value = new Map(content.items.map((i) => [i.key, i.value]));
  return (
    <ActionForm action={saveLetter} className="flex flex-col gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="membershipId" value={membershipId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="letterId" value={letterId} />
      <input type="hidden" name="seen" value={seen} />
      <input type="hidden" name="replaces" value={replaces} />
      <TintBox heading="h2" tone="mauve" title={t("top")}>
        <BoxBody className="md:grid md:grid-cols-2">
          <Field id="l-title" label={t("title")}>
            <Input name="title" required maxLength={120} defaultValue={content.title} />
          </Field>
          <Field id="l-employer" label={t("employer")} hint={t("employerHint")}>
            <Input name="employer" required maxLength={160} defaultValue={content.employer} />
          </Field>
          <div className="md:col-span-2">
            <Field id="l-address" label={t("address")}>
              <Input
                name="employerAddress"
                maxLength={400}
                defaultValue={content.employer_address}
              />
            </Field>
          </div>
        </BoxBody>
      </TintBox>
      {GROUPS.map(({ when, tone }) => {
        const group = specs.filter((i) => i.when === when);
        return group.length ? (
          <TintBox
            key={when}
            heading="h2"
            tone={tone}
            title={t(kind === "contract" ? `groups.${when}` : "groups.short")}
          >
            <BoxBody className="md:grid md:grid-cols-2">
              {group.map((i) => (
                <div key={i.key} className={i.long ? "md:col-span-2" : undefined}>
                  <Field id={`l-${i.key}`} label={i.label} hint={i.hint}>
                    {i.long ? (
                      <Textarea
                        name={`item_${i.key}`}
                        rows={2}
                        maxLength={2000}
                        defaultValue={value.get(i.key)}
                      />
                    ) : (
                      <Input
                        name={`item_${i.key}`}
                        maxLength={2000}
                        defaultValue={value.get(i.key)}
                      />
                    )}
                  </Field>
                </div>
              ))}
            </BoxBody>
          </TintBox>
        ) : null;
      })}
      <TintBox heading="h2" tone="peach" title={t("parts")}>
        <BoxBody>
          {parts.map((p, i) => (
            <fieldset key={p.id} className="flex flex-col gap-3">
              <legend className="sr-only">{t("part", { n: i + 1 })}</legend>
              <Field id={`l-h${p.id}`} label={t("heading", { n: i + 1 })}>
                <Input name="heading" maxLength={120} defaultValue={p.heading} />
              </Field>
              <Field id={`l-t${p.id}`} label={t("words", { n: i + 1 })}>
                <Textarea name="text" rows={4} maxLength={6000} defaultValue={p.text} />
              </Field>
            </fieldset>
          ))}
          {parts.length < 40 ? (
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() =>
                setParts([
                  ...parts,
                  { id: Math.max(-1, ...parts.map((p) => p.id)) + 1, heading: "", text: "" },
                ])
              }
            >
              {t("addPart")}
            </Button>
          ) : null}
          <p className="text-muted-foreground text-sm">{t("partsHint")}</p>
        </BoxBody>
      </TintBox>
      <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
