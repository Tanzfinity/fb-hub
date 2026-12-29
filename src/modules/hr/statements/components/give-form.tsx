"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { BoxBody } from "@/components/ui/open-row";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { formatDate } from "@/core/time";
import { giveStatement } from "../actions";
import { HOW, type StatementPerson } from "../types";

/** The people who still have to be given the statement, all ticked, and how it is given. */
export function GiveForm({
  orgSlug,
  people,
  today,
}: {
  orgSlug: string;
  people: StatementPerson[];
  today: string;
}) {
  const t = useTranslations("hr.union.give");
  const [how, setHow] = useState<string>("app");
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const chosen = people.filter((p) => !off.has(p.membership_id)).length;
  return (
    <ActionForm action={giveStatement} className="gap-0">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <ul className="divide-border border-border max-h-96 divide-y overflow-y-auto border-t">
        {people.map((p) => (
          <li key={p.membership_id}>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 px-5 py-2">
              <input
                type="checkbox"
                name="person"
                value={p.membership_id}
                checked={!off.has(p.membership_id)}
                data-controlled={!off.has(p.membership_id)}
                onChange={(e) => {
                  const next = new Set(off);
                  if (e.target.checked) next.delete(p.membership_id);
                  else next.add(p.membership_id);
                  setOff(next);
                }}
                className="accent-primary size-5 shrink-0"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold break-words">{p.name}</span>
                <span className="text-muted-foreground text-sm">
                  {p.given_on ? t("before", { date: formatDate(p.given_on) }) : t("never")}
                </span>
              </span>
              {p.due_on ? (
                <span
                  className={
                    p.due_on < today ? "font-bold text-(--danger-text)" : "text-sm font-semibold"
                  }
                >
                  {p.due_on < today
                    ? t("late", { date: formatDate(p.due_on) })
                    : t("by", { date: formatDate(p.due_on) })}
                </span>
              ) : null}
            </label>
          </li>
        ))}
      </ul>
      <BoxBody>
        <div className="grid gap-4 md:max-w-2xl md:grid-cols-2">
          <Field id="g-how" label={t("how")}>
            <Select name="how" value={how} onChange={(e) => setHow(e.target.value)}>
              {HOW.map((h) => (
                <option key={h} value={h}>
                  {t(`ways.${h}`)}
                </option>
              ))}
            </Select>
          </Field>
          {how === "app" ? null : (
            <Field id="g-on" label={t("on")}>
              <Input name="on" type="date" required max={today} defaultValue={today} />
            </Field>
          )}
        </div>
        <p className="text-muted-foreground text-sm">{t(`hint.${how as "app"}`)}</p>
        <SubmitButton disabled={!chosen} className="self-start max-md:w-full">
          {t(how === "app" ? "submit" : "record", { n: chosen })}
        </SubmitButton>
      </BoxBody>
    </ActionForm>
  );
}
