"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { BoxBody, OpenRows } from "@/components/ui/open-row";
import { formatPence } from "@/core/money";
import { removeAccounts, saveMatches, savePeople } from "../import/actions";
import { hasArea, LEFT_OUT, matchOf, type MatchLine } from "../import/match";
import { changedMatches, same, type Choices } from "../import/preview";
import { formatMonth } from "../months";
import type { SetupLine } from "../setup";
import { AREAS } from "../statement";

export type MonthAmount = { month: string; pence: number };
export type AccountToMatch = {
  key: string;
  code: string;
  name: string;
  pence: number;
  /** Month by month, when there is more than one. */
  months?: MonthAmount[];
};
const SECTIONS = ["sales", "stock", "wages", "direct", "shared", "property", "below"] as const;
/** Rows drawn at once: each holds two lists, and a file can have thousands. */
const STEP = 25;
/** More months than this are opened. */
const MONTHS_SHOWN = 3;

/** An amount in words: what it does to the profit. */
export function useEffectWords() {
  const t = useTranslations("finance.import.match");
  return (pence: number) =>
    pence === 0
      ? t("nothing")
      : t(pence < 0 ? "out" : "in", { amount: formatPence(Math.abs(pence)) });
}

/** The amount of each month: added together, one that was cut at its comma can't be seen. */
export function MonthAmounts({ months }: { months?: MonthAmount[] }) {
  const t = useTranslations("finance.import.match");
  const words = useEffectWords();
  if (!months || months.length < 2) return null;
  const list = (
    <ul className="text-sm">
      {months.map((m) => (
        <li key={m.month} className="flex flex-wrap justify-between gap-x-4 sm:justify-start">
          <span className="sm:w-36">{formatMonth(m.month)}</span>
          <span>{words(m.pence)}</span>
        </li>
      ))}
    </ul>
  );
  if (months.length <= MONTHS_SHOWN) return list;
  return (
    <details>
      <summary className="text-accent-text min-h-6 w-fit cursor-pointer text-sm font-bold">
        {t("byMonth", { count: months.length })}
      </summary>
      {list}
    </details>
  );
}

/** One group of accounts, each with its line and, where the line has one, its part of the business. */
export function MatchRows({
  title,
  hint,
  accounts,
  choices,
  onChange,
  lines,
  linesOf = () => lines,
  notes = {},
}: {
  title: string;
  hint: string;
  accounts: AccountToMatch[];
  choices: Choices;
  onChange: (key: string, line: MatchLine | null, area?: string) => void;
  /** The lines this person can use here (accountLines). */
  lines: readonly SetupLine[];
  /** Those of one account, where the accounts are of several places. */
  linesOf?: (key: string) => readonly SetupLine[];
  /** What to say under an account while it has no line, by its key. */
  notes?: Record<string, string>;
}) {
  const t = useTranslations("finance.import.match");
  const tf = useTranslations("finance");
  const words = useEffectWords();
  const [shown, setShown] = useState(STEP);
  if (accounts.length === 0) return null;
  return (
    <section aria-label={title} className="border-border border-t">
      <div className="px-5 pt-4 pb-3">
        <h3 className="flex justify-between gap-3 font-bold">
          {title}
          <span className="shrink-0">{t("count", { count: accounts.length })}</span>
        </h3>
        <p className="text-muted-foreground text-sm">{hint}</p>
      </div>
      <OpenRows className="rounded-none">
        {accounts.slice(0, shown).map((a) => {
          const m = choices[a.key] ?? null;
          const name = [a.code, a.name].filter(Boolean).join(" ");
          const line = m?.line ?? "";
          const own = linesOf(a.key);
          // A line somebody else chose, which this person cannot choose, stays what it is.
          const kept = line && line !== LEFT_OUT && !own.some((l) => l.key === line);
          return (
            <div
              key={a.key}
              className="grid gap-x-4 gap-y-2 px-5 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:items-center"
            >
              <div className="min-w-0">
                <p className="leading-[1.45] font-semibold break-words">{name}</p>
                <p className="text-muted-foreground text-sm">
                  {a.months && a.months.length > 1
                    ? t("together", { amount: words(a.pence) })
                    : words(a.pence)}
                </p>
                <MonthAmounts months={a.months} />
                {!m && notes[a.key] ? <p className="text-sm">{notes[a.key]}</p> : null}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  aria-label={t("line", { name })}
                  value={line}
                  onChange={(e) => onChange(a.key, (e.target.value || null) as MatchLine | null)}
                >
                  <option value="">{t("none")}</option>
                  {SECTIONS.map((s) => {
                    const inside = own.filter((l) => l.section === s);
                    return inside.length ? (
                      <optgroup key={s} label={tf(`sections.${s}`)}>
                        {inside.map((l) => (
                          <option key={l.key} value={l.key}>
                            {tf(`lines.${l.key}` as "lines.rent")}
                          </option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                  <optgroup label={t("leftOutGroup")}>
                    {kept ? (
                      <option value={line}>{tf(`lines.${line}` as "lines.rent")}</option>
                    ) : null}
                    <option value={LEFT_OUT}>{t("leftOut")}</option>
                  </optgroup>
                </Select>
                {m && hasArea(m.line) ? (
                  <Select
                    aria-label={t("area", { name })}
                    value={m.area}
                    onChange={(e) => onChange(a.key, m.line, e.target.value)}
                  >
                    {AREAS.map((x) => (
                      <option key={x} value={x}>
                        {tf(`areas.${x}`)}
                      </option>
                    ))}
                  </Select>
                ) : null}
              </div>
            </div>
          );
        })}
      </OpenRows>
      {accounts.length > shown ? (
        <div className="border-border border-t px-5 py-3">
          <Button type="button" variant="outline" onClick={() => setShown(shown + STEP * 4)}>
            {t("more", { count: accounts.length - shown })}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** The new match when a line or a part of the business is chosen. */
export const chosen = (line: MatchLine | null, area?: string) =>
  line ? matchOf(line, (area ?? "shared") as (typeof AREAS)[number]) : null;

/** The accounts of a month that is already in: match them again. */
export function SavedMatches({
  orgSlug,
  locationId,
  seen,
  accounts,
  saved,
  lines,
}: {
  orgSlug: string;
  locationId: string;
  seen: string;
  accounts: AccountToMatch[];
  saved: Choices;
  lines: readonly SetupLine[];
}) {
  const t = useTranslations("finance.import");
  const [choices, setChoices] = useState(saved);
  const changed = changedMatches(choices, saved);
  const set = (key: string, line: MatchLine | null, area?: string) =>
    setChoices((old) => ({ ...old, [key]: chosen(line, area) }));
  // The groups follow what is saved, so a row does not jump away while its line is being chosen.
  const open = accounts.filter((a) => same(saved[a.key], null));
  const done = accounts.filter((a) => !same(saved[a.key], null));
  return (
    <ActionForm action={saveMatches} className="gap-0">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="seen" value={seen} />
      <input type="hidden" name="choices" value={JSON.stringify(changed)} />
      <MatchRows
        title={t("match.notMatched")}
        hint={t("match.notMatchedHint")}
        accounts={open}
        choices={choices}
        onChange={set}
        lines={lines}
      />
      <MatchRows
        title={t("match.matched")}
        hint={t("match.matchedHint")}
        accounts={done}
        choices={choices}
        onChange={set}
        lines={lines}
      />
      <BoxBody>
        <p className="text-muted-foreground text-sm">{t("match.leftOutNote")}</p>
        <SubmitButton className="self-start" disabled={changed.length === 0}>
          {t("saveMatches")}
        </SubmitButton>
      </BoxBody>
    </ActionForm>
  );
}

/** How many people the wages in the accounts are for: it decides who else sees them. */
export function PeopleField({
  several = false,
  value,
}: {
  /** The file has several months: one number for all of them. */
  several?: boolean;
  value?: number | null;
}) {
  const t = useTranslations("finance.import.people");
  return (
    <div className="max-w-xl">
      <Field
        id="accounts-people"
        label={t("label")}
        hint={several ? `${t("several")} ${t("hint")}` : t("hint")}
      >
        <Input
          type="number"
          name="people"
          inputMode="numeric"
          min={1}
          max={100_000}
          defaultValue={value ?? ""}
        />
      </Field>
    </div>
  );
}

/** The number for accounts that are already in: added or corrected without uploading again. */
export function SavedPeople({
  orgSlug,
  id,
  seen,
  people,
}: {
  orgSlug: string;
  id: string;
  seen: string;
  people: number | null;
}) {
  const t = useTranslations("finance.import.people");
  return (
    <ActionForm action={savePeople} className="border-border border-t px-5 pt-4 pb-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen} />
      <PeopleField value={people} />
      <SubmitButton variant="secondary" className="self-start">
        {t("save")}
      </SubmitButton>
    </ActionForm>
  );
}

export function RemoveAccounts({
  orgSlug,
  id,
  month,
  fromLink = false,
}: {
  orgSlug: string;
  id: string;
  month: string;
  /** From the accounting software: every place of that company goes with it. */
  fromLink?: boolean;
}) {
  const t = useTranslations("finance.import.remove");
  const tl = useTranslations("finance.links.figures");
  return (
    <ActionForm action={removeAccounts}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="id" value={id} />
      <p className="text-muted-foreground">
        {fromLink
          ? tl("removeBody", { month: formatMonth(month) })
          : t("body", { month: formatMonth(month) })}
      </p>
      <SubmitButton variant="destructive" className="self-start">
        {t("action")}
      </SubmitButton>
    </ActionForm>
  );
}
