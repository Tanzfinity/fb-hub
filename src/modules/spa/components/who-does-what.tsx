"use client";

import { startTransition, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { setTherapistTreatmentsAction } from "../actions";
import {
  saveChanged,
  ticked,
  withTick,
  type Ticks,
  type WhoPerson,
  type WhoTreatment,
} from "../who-does-what";

/**
 * Which treatments each person does: the therapists first, everybody else in one closed row, and
 * one Save for the page (owner, 23/12/2026, T4). Only people whose ticks changed are sent.
 */
export function WhoDoesWhat({
  orgSlug,
  locationId,
  treatments,
  people,
}: {
  orgSlug: string;
  locationId: string;
  treatments: WhoTreatment[];
  people: WhoPerson[];
}) {
  const t = useTranslations("spa.treatments");
  const [ticks, setTicks] = useState<Ticks>({});
  const therapists = people.filter((p) => p.linked.length > 0);
  const others = people.filter((p) => p.linked.length === 0);

  const row = (p: WhoPerson) => {
    const on = ticked(p, ticks);
    return (
      <OpenRow
        key={p.id}
        title={p.name}
        meta={
          treatments
            .filter((tr) => on.has(tr.id))
            .map((tr) => tr.name)
            .join(", ") || t("noTreatments")
        }
      >
        <fieldset>
          <legend className="sr-only">{p.name}</legend>
          <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-4">
            {treatments.map((tr) => (
              <label key={tr.id} className="flex min-h-11 items-center gap-2">
                <input
                  data-controlled={on.has(tr.id)}
                  type="checkbox"
                  className="accent-primary size-5 shrink-0"
                  checked={on.has(tr.id)}
                  onChange={(e) => {
                    const yes = e.target.checked;
                    setTicks((now) => withTick(now, p.id, tr.id, yes));
                  }}
                />
                {tr.name}
              </label>
            ))}
          </div>
        </fieldset>
      </OpenRow>
    );
  };

  return (
    <ActionForm
      className="gap-0 [&>[role=alert]]:m-5 [&>[role=status]]:m-5"
      action={async () => {
        const { result, saved } = await saveChanged({
          orgSlug,
          locationId,
          treatments,
          people,
          ticks,
          action: setTherapistTreatmentsAction,
          words: {
            nothing: t("nothingChanged"),
            failed: (name, message) => t("saveFailedFor", { name, message }),
          },
        });
        // Saved ticks are the page's own again; the ones refused stay as they were ticked.
        startTransition(() =>
          setTicks((now) =>
            Object.fromEntries(Object.entries(now).filter(([id]) => !saved.includes(id))),
          ),
        );
        return result;
      }}
    >
      <OpenRows className="rounded-none">
        {therapists.map(row)}
        {others.length ? (
          <OpenRow
            title={t("everybodyElse")}
            meta={t("everybodyElseBody")}
            word={others.length}
            flush
          >
            {others.map(row)}
          </OpenRow>
        ) : null}
      </OpenRows>
      <BoxBody>
        <SubmitButton size="md" className="self-start">
          {t("saveWho")}
        </SubmitButton>
      </BoxBody>
    </ActionForm>
  );
}
