"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { formatDate } from "@/core/time";
import { answerSecondOff, askSecondOff } from "../actions";

/** The approval that is on: the second person for pay changes, or the approval of each vacancy. */
type What = "pay_second_person" | "vacancy_approval";

export type SecondOffState = {
  can_ask: boolean;
  /** Names of the other people who could confirm. */
  others: string[];
  waiting: { id: string; asked_at: string; mine: boolean; by_name: string | null } | null;
};

/** An approval is on. Switching it off: one asks, another confirms. */
export function SecondOff({
  orgSlug,
  what,
  title,
  state,
  canEdit,
}: {
  orgSlug: string;
  what: What;
  title: string;
  state: SecondOffState;
  canEdit: boolean;
}) {
  const t = useTranslations("hr.setup.pay");
  const { waiting: w, others, can_ask: canAsk } = state;
  return (
    <section
      aria-labelledby={`off-${what}`}
      className="border-border flex flex-col gap-2 rounded-sm border p-3 md:max-w-3xl"
    >
      <h3 id={`off-${what}`} className="font-semibold">
        {title}
      </h3>
      <p className="text-muted-foreground text-sm">
        {t("offRule")} {t("offCounts")}{" "}
        {canEdit
          ? others.length
            ? t("offWho", { names: others.join(", ") })
            : canAsk
              ? t("offNobody")
              : null
          : null}
      </p>
      {w ? (
        <p className="text-sm">
          {w.mine
            ? t("offMine", { date: formatDate(w.asked_at) })
            : t("offAsked", {
                name: w.by_name || t("offSomebody"),
                date: formatDate(w.asked_at),
              })}
        </p>
      ) : null}
      {canAsk && w && !w.mine ? (
        <div className="flex flex-wrap gap-2">
          <Answer
            orgSlug={orgSlug}
            what={what}
            id={w.id}
            answer="confirm"
            label={t("offConfirm")}
          />
          <Answer orgSlug={orgSlug} what={what} id={w.id} answer="refuse" label={t("offRefuse")} />
        </div>
      ) : null}
      {canAsk && w?.mine ? (
        <Answer
          orgSlug={orgSlug}
          what={what}
          id={w.id}
          answer="take_back"
          label={t("offTakeBack")}
        />
      ) : null}
      {canAsk && (!w || (w.mine && !others.length)) ? (
        <ActionForm action={askSecondOff}>
          <input type="hidden" name="orgSlug" value={orgSlug} />
          <input type="hidden" name="what" value={what} />
          {others.length ? null : <CheckboxTile name="alone" value="on" label={t("offAlone")} />}
          <SubmitButton size="md" variant="secondary" className="self-start max-md:w-full">
            {others.length ? t("offAsk") : t("offAloneDo")}
          </SubmitButton>
        </ActionForm>
      ) : null}
    </section>
  );
}

function Answer({
  orgSlug,
  what,
  id,
  answer,
  label,
}: {
  orgSlug: string;
  what: What;
  id: string;
  answer: "confirm" | "refuse" | "take_back";
  label: string;
}) {
  return (
    <ActionForm action={answerSecondOff}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="what" value={what} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="answer" value={answer} />
      <SubmitButton size="md" variant="secondary">
        {label}
      </SubmitButton>
    </ActionForm>
  );
}
