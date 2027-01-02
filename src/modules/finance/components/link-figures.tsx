"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Badge } from "@/components/ui/feedback";
import { Field, Input, Label, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import type { MatchLine } from "../import/match";
import {
  addsUp,
  compare,
  firstPlace,
  hasWages,
  type ComparedRow,
  type Here,
} from "../link-compare";
import { applyFigures } from "../link-figure-actions";
import {
  choiceKey,
  matchesToSave,
  peopleToSave,
  startingMatches,
  type ReadAccount,
  type ReadChoices,
  type ReadPart,
} from "../link-read";
import { formatMonth } from "../months";
import { formatShare } from "../pl-words";
import type { SetupLine } from "../setup";
import { USE_FORM } from "./use-form";
import { chosen, MatchRows } from "./account-matches";
import { FigureTable, type FigureCell } from "./figure-table";

export type PlaceOfMonth = ReadPart & {
  name: string;
  /** What Taventra Hub has there now. */
  here: Here;
  /** Not like for like. */
  unlike: boolean;
  /** The lines this person can use there. */
  lines: SetupLine[];
};
export type OtherMonth = { month: string; href: string; difference: number | null };

const money = (pence: number) => formatPence(pence).replace("-", "\u2212");
const at = (location: string | null) => location ?? "business";

/**
 * One month of a company: here and in Xero side by side, whether it adds up, what to know before, and the match of each
 * account. All places are used together, so what is chosen for one stays while another is on show.
 */
export function LinkFigures({
  orgSlug,
  read,
  month,
  seen,
  may,
  company,
  places,
  first,
  own,
  accounts,
  closed,
  running,
  minPeople,
}: {
  orgSlug: string;
  read: string;
  month: string;
  seen: string;
  /** What this month allows (link-compare.ts, mayDo). */
  may: "use" | "match" | null;
  company: string;
  places: PlaceOfMonth[];
  /** The place chosen at the top of Taventra Hub. */
  first: string | null;
  own: number | null;
  accounts: ReadAccount[];
  /** Other months that are closed and differ since. */
  closed: OtherMonth[];
  /** The month isn't over. */
  running: boolean;
  /** A wage total for fewer people stays hidden. */
  minPeople: number;
}) {
  const t = useTranslations("finance.links.figures");
  const tf = useTranslations("finance");
  const linesAt = (location: string | null) =>
    places.find((p) => p.location === location)?.lines ?? [];
  const [start] = useState(() =>
    startingMatches(accounts, (location) => linesAt(location).map((l) => l.key)),
  );
  const [choices, setChoices] = useState<ReadChoices>(start);
  const [shown, setShown] = useState(at(firstPlace(places, first).location));
  const [people, setPeople] = useState<Record<string, string>>(() =>
    Object.fromEntries(places.map((p) => [at(p.location), String(p.now_people ?? "")])),
  );

  const place = places.find((p) => at(p.location) === shown) ?? places[0];
  const several = places.length > 1;
  const nameOf = (location: string | null) =>
    places.find((p) => p.location === location)?.name ?? "";
  const keyOf = (a: ReadAccount) => choiceKey(a.location_id, a.account_key);
  const byKey = new Map(accounts.map((a) => [keyOf(a), a]));
  const isSaved = (key: string) => byKey.get(key)!.line !== null;
  const isSuggested = (key: string) => !isSaved(key) && Boolean(start[key]);
  const open = accounts.filter((a) => !choices[keyOf(a)]).length;
  const suggested = accounts.filter((a) => isSuggested(keyOf(a)) && choices[keyOf(a)]).length;
  const changed = matchesToSave(accounts, choices);
  const waged = may ? places.filter((p) => hasWages(accounts, choices, p.location)) : [];
  const newPeople = waged.some((p) => people[at(p.location)] !== String(p.now_people ?? ""));
  const sum = addsUp({ parts: places, own_pence: own });
  const files = places.filter((p) => p.now_source === "file");
  const ends = places.filter((p) => p.state === "ends");
  const fresh = may === "use" && places.some((p) => p.state === "new");

  const rows = compare(place, place.here, accounts, choices, place.unlike);
  const noteOf = (r: ComparedRow) =>
    r.margins
      ? t("rowNote.margins", {
          here: formatShare(r.margins.here),
          xero: formatShare(r.margins.xero),
        })
      : r.key === "unmatched" || r.key === "leftOut"
        ? t(`rowNote.${r.key}`)
        : r.why
          ? t(`why.${r.why}`)
          : undefined;
  const hereCell = ({ here }: ComparedRow): FigureCell =>
    here === null
      ? { value: "" }
      : here.pence !== null
        ? { value: money(here.pence), unit: t("here") }
        : {
            value:
              here.word === "none"
                ? t("nothingHere")
                : here.word === "whole"
                  ? t("inWhole")
                  : tf(`pl.words.${here.word}`),
            tone: "quiet",
            unit: t("here"),
          };
  const xeroCell = (r: ComparedRow): FigureCell =>
    r.xero !== null
      ? { value: money(r.xero) }
      : {
          value: t(r.key === "ebitda" && r.why === "not_matched" ? "incomplete" : "missing"),
          tone: "quiet",
        };
  const differenceCell = ({ difference: d }: ComparedRow): FigureCell =>
    d === null
      ? { value: "" }
      : { value: money(d), tone: d === 0 ? "good" : d < 0 ? "bad" : undefined };

  const groups = (
    [
      ["notMatched", (k: string) => !isSaved(k) && !isSuggested(k)],
      ["suggested", isSuggested],
      ["matched", isSaved],
    ] as const
  ).map(([key, inGroup]) => ({ key, list: accounts.filter((a) => inGroup(keyOf(a))) }));
  const notes = Object.fromEntries(
    accounts
      .filter((a) => a.location_id !== null && /\bcorporation tax\b/i.test(a.name))
      .map((a) => [keyOf(a), t("taxNote")]),
  );
  const button =
    may === "use"
      ? t("use")
      : changed.length || !newPeople
        ? t("saveMatches", { count: changed.length })
        : tf("import.people.save");

  const closedRows = closed.map((m) => (
    <ActionRow
      key={m.month}
      title={t("closedMonth", { month: formatMonth(m.month) })}
      meta={
        m.difference === null
          ? t("closedMetaPlain")
          : t("closedMeta", { amount: formatPence(Math.abs(m.difference)) })
      }
    >
      <RowLink href={m.href}>
        {t("seeWhy")}
        <span className="sr-only">, {formatMonth(m.month)}</span>
      </RowLink>
    </ActionRow>
  ));
  return (
    <ActionForm id={USE_FORM} action={applyFigures} className="gap-5">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="read" value={read} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="seen" value={seen} />
      <input type="hidden" name="choices" value={JSON.stringify(changed)} />
      <input
        type="hidden"
        name="people"
        value={JSON.stringify(
          peopleToSave(
            waged.map((p) => ({
              location: p.location,
              people: people[at(p.location)] === "" ? null : Number(people[at(p.location)]),
            })),
          ),
        )}
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,8fr)_minmax(0,5fr)] lg:items-start">
        <TintBox heading="h2" tone="peach" title={t("compareTitle")} count={t("withoutVat")}>
          {several ? (
            <div className="border-border flex items-center gap-3 border-t px-5 py-3">
              <Label htmlFor="figures-place" className="shrink-0">
                {t("place")}
              </Label>
              <Select
                id="figures-place"
                value={shown}
                onChange={(e) => setShown(e.target.value)}
                className="min-w-0 flex-1 sm:max-w-72"
              >
                {places.map((p) => (
                  <option key={at(p.location)} value={at(p.location)}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}
          {!may && suggested ? (
            <p className="border-border border-t px-5 py-3">
              {t("suggested", { count: suggested })}. {t("suggestedHint")}
            </p>
          ) : null}
          {place.unlike ? (
            <p className="border-border border-t px-5 py-3">{t("unlike", { company })}</p>
          ) : null}
          <FigureTable
            label={`${t("compareTitle")}, ${place.name}`}
            level
            columns={[
              t("columns.line"),
              t("columns.here"),
              t("columns.xero"),
              t("columns.difference"),
            ]}
            rows={rows.map((r) => ({
              key: r.key,
              name: t(`rows.${r.key}`),
              note: noteOf(r),
              strong: r.key === "ebitda" ? true : r.key === "net" ? "soft" : undefined,
              cells: [hereCell(r), xeroCell(r), differenceCell(r)],
            }))}
          />
        </TintBox>
        <div className="flex min-w-0 flex-col gap-5">
          <TintBox
            heading="h2"
            tone="mauve"
            title={t("addsTitle")}
            action={
              sum.own === null ? undefined : (
                <Badge tone={sum.agrees ? "success" : "danger"}>
                  {t(sum.agrees ? "agrees" : "differs")}
                </Badge>
              )
            }
          >
            <FigureTable
              label={t("addsTitle")}
              level
              columns={[t("place"), t("columns.xero")]}
              rows={[
                ...sum.parts.map((p) => ({
                  key: at(p.location),
                  name: nameOf(p.location),
                  cells: [
                    p.pence === null
                      ? { value: t("missing"), tone: "quiet" as const }
                      : { value: money(p.pence) },
                  ],
                })),
                {
                  key: "own",
                  name: t("netInXero"),
                  strong: true,
                  cells: [{ value: sum.own === null ? t("missing") : money(sum.own) }],
                },
              ]}
            />
          </TintBox>
          {may ? (
            <TintBox heading="h2" tone="cream" title={t("beforeTitle")}>
              <OpenRows>
                {open ? (
                  <ToMatch title={t("open", { count: open })} meta={t("openMeta")} alert>
                    {t("toMatch")}
                  </ToMatch>
                ) : null}
                {suggested ? (
                  <ToMatch title={t("suggested", { count: suggested })} meta={t("suggestedMeta")}>
                    {t("toCheck")}
                  </ToMatch>
                ) : null}
                {waged.map((p) => {
                  const key = at(p.location);
                  const n = Number(people[key]);
                  const known = people[key] !== "" && Number.isInteger(n) && n > 0;
                  const what = known ? t("wagesFor", { count: n }) : t("wagesUnknown");
                  return (
                    <OpenRow
                      key={key}
                      phoneFit
                      title={several ? t("wagesAt", { place: p.name, what }) : what}
                      meta={known ? t("wagesMeta", { min: minPeople }) : t("wagesUnknownMeta")}
                      openLabel={t(known ? "change" : "add")}
                    >
                      <Field id={`people-${key}`} label={t("people")} hint={t("peopleHint")}>
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={100_000}
                          value={people[key]}
                          onChange={(e) => setPeople((old) => ({ ...old, [key]: e.target.value }))}
                        />
                      </Field>
                    </OpenRow>
                  );
                })}
                {may === "use" && files.length ? (
                  <ActionRow title={t("fileStops")} meta={files.map((p) => p.name).join(", ")} />
                ) : null}
                {may === "use"
                  ? ends.map((p) => (
                      <ActionRow
                        key={`ends-${at(p.location)}`}
                        title={t("ends", { place: p.name })}
                        meta={t("endsMeta")}
                      />
                    ))
                  : null}
                {fresh ? <ActionRow title={t("replaces")} meta={t("replacesMeta")} /> : null}
                {may && running ? <ActionRow title={t("running")} meta={t("runningMeta")} /> : null}
                {closedRows.length > 1 ? (
                  <OpenRow
                    flush
                    phoneFit
                    title={t("closedMonths", { count: closedRows.length })}
                    meta={t("closedMonthsMeta")}
                  >
                    <div className="divide-border divide-y">{closedRows}</div>
                  </OpenRow>
                ) : (
                  closedRows
                )}
              </OpenRows>
            </TintBox>
          ) : null}
        </div>
      </div>
      {may ? (
        <TintBox
          id="match"
          heading="h2"
          tone="mauve"
          title={t("matchTitle")}
          count={t("matchCount", { done: accounts.length - open, all: accounts.length })}
          className="scroll-mt-24"
        >
          {groups.map(({ key, list }) => (
            <MatchRows
              key={key}
              title={tf(`import.match.${key}`)}
              hint={key === "notMatched" ? tf("import.match.notMatchedHint") : t(`${key}Hint`)}
              accounts={list.map((a) => ({
                key: keyOf(a),
                code: "",
                name: several
                  ? t("nameAt", { name: a.name, place: nameOf(a.location_id) })
                  : a.name,
                pence: a.amount_pence,
              }))}
              choices={choices}
              onChange={(k, line: MatchLine | null, area) =>
                setChoices((old) => ({ ...old, [k]: chosen(line, area) }))
              }
              lines={place.lines}
              linesOf={(k) => linesAt(byKey.get(k)!.location_id)}
              notes={notes}
            />
          ))}
          <BoxBody>
            <p className="text-muted-foreground text-sm">{t("matchNote")}</p>
            <SubmitButton
              className="self-start"
              disabled={may === "match" && changed.length === 0 && !newPeople}
            >
              {button}
            </SubmitButton>
          </BoxBody>
        </TintBox>
      ) : null}
    </ActionForm>
  );
}

const ToMatch = ({
  title,
  meta,
  alert,
  children,
}: {
  title: string;
  meta: string;
  alert?: boolean;
  children: string;
}) => (
  <ActionRow
    title={<span className={alert ? "text-(--danger-text)" : undefined}>{title}</span>}
    meta={meta}
  >
    <RowLink href="#match">
      {children}
      <span className="sr-only">, {title}</span>
    </RowLink>
  </ActionRow>
);
const RowLink = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link
    href={href}
    className="text-accent-text inline-flex min-h-11 shrink-0 items-center self-start font-bold underline-offset-4 hover:underline md:self-auto"
  >
    {children}
  </Link>
);
