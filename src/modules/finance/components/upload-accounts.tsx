"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { ActionResult } from "@/core/action-result";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { checkAccounts, importAccounts } from "../import/actions";
import type { MatchLine } from "../import/match";
import { ACCOUNTS_MAX_BYTES } from "../import/parse";
import {
  canSave,
  changedMatches,
  monthsOf,
  same,
  savedChoices,
  startingChoices,
  type Choices,
  type Preview,
} from "../import/preview";
import { formatMonth } from "../months";
import type { SetupLine } from "../setup";
import { chosen, MatchRows, useEffectWords, type AccountToMatch } from "./account-matches";
import { MonthSelect } from "./cost-fields";

type Place = { orgSlug: string; locationId: string; name: string };
/** What one request can hold, with room for the other fields. */
const REQUEST_MAX = 960 * 1024;
const NAMES_SHOWN = 10;

/**
 * Upload, preview, match, save. The file stays in the browser until "Save", and is sent a second time then: the
 * server reads it again, so what is saved is what the file says.
 */
export function UploadAccounts({
  place,
  months,
  now,
  lines,
}: {
  place: Place;
  months: string[];
  /** This month: its accounts can still change. */
  now: string;
  lines: readonly SetupLine[];
}) {
  const t = useTranslations("finance.import");
  const [found, setFound] = useState<{
    file: File;
    month: string;
    preview: Preview;
    at: number;
  } | null>(null);
  const [choices, setChoices] = useState<Choices>({});

  const check = async (_: ActionResult, fd: FormData): Promise<ActionResult> => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > ACCOUNTS_MAX_BYTES)
      return { status: "error", message: t("file.tooBig") };
    // A copy: a file that is saved again on the computer can no longer be read by the browser.
    const copy = new File([await file.arrayBuffer()], file.name, { type: file.type });
    const result = await checkAccounts({}, fd);
    if (result.status === "success" && result.data) {
      const preview = result.data as Preview;
      setChoices((old) => {
        const start = startingChoices(preview.parsed, preview.check);
        // Checked again: what the person chose stays.
        return found
          ? Object.fromEntries(Object.entries(start).map(([k, m]) => [k, k in old ? old[k] : m]))
          : start;
      });
      setFound({
        file: copy,
        month: String(fd.get("month") ?? ""),
        preview,
        at: (found?.at ?? 0) + 1,
      });
    }
    return result;
  };

  if (found)
    return (
      <CheckedAccounts
        key={found.at}
        place={place}
        {...found}
        now={now}
        lines={lines}
        choices={choices}
        setChoices={setChoices}
        check={check}
        close={() => setFound(null)}
      />
    );
  return (
    <TintBox heading="h2" tone="peach" title={t("uploadTitle")} count={place.name}>
      <BoxBody>
        <p className="max-w-3xl">{t("steps")}</p>
        <ActionForm action={check} hideSuccess>
          <input type="hidden" name="orgSlug" value={place.orgSlug} />
          <input type="hidden" name="locationId" value={place.locationId} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="accounts-file" label={t("fileLabel")} hint={t("fileHint")}>
              <Input
                type="file"
                name="file"
                required
                accept=".xlsx,.csv,.txt,.tsv"
                className="h-auto py-2 file:mr-3"
              />
            </Field>
            <Field id="accounts-month" label={t("month")} hint={t("monthHint")}>
              <MonthSelect name="month" months={months} empty={t("monthInFile")} />
            </Field>
          </div>
          <SubmitButton className="self-start">{t("check")}</SubmitButton>
        </ActionForm>
      </BoxBody>
    </TintBox>
  );
}

/** "Loss of £20.00" is said in words, never by a sign alone. */
const useProfitWords = () => {
  const t = useTranslations("finance.import");
  return (pence: number) =>
    pence < 0 ? t("loss", { amount: formatPence(-pence) }) : formatPence(pence);
};

function CheckedAccounts({
  place,
  file,
  month,
  preview: { parsed, check: checked, file: name },
  now,
  lines,
  choices,
  setChoices,
  check,
  close,
}: {
  place: Place;
  file: File;
  month: string;
  preview: Preview;
  now: string;
  lines: readonly SetupLine[];
  choices: Choices;
  setChoices: React.Dispatch<React.SetStateAction<Choices>>;
  check: (s: ActionResult, fd: FormData) => Promise<ActionResult>;
  close: () => void;
}) {
  const t = useTranslations("finance.import");
  const tc = useTranslations("common");
  const profit = useProfitWords();
  const words = useEffectWords();
  const title = useRef<HTMLDivElement>(null);
  // The form is gone and the answer is in its place: keyboard and screen readers go there.
  useEffect(() => title.current?.focus(), []);

  const { mode, months, rows } = monthsOf(parsed, checked, choices);
  const saved = savedChoices(checked);
  const start = startingChoices(parsed, checked);
  const accounts = rows.map((r): AccountToMatch & { key: string } => ({
    key: r.key,
    code: r.code,
    name: r.name,
    pence: Object.values(r.amounts).reduce((a, b) => a + b, 0),
  }));
  // The groups are those of the check, so a row does not jump away while its line is being chosen.
  const isSaved = (key: string) => !same(saved[key], null);
  const isSuggested = (key: string) => !isSaved(key) && !same(start[key], null);
  const set = (key: string, line: MatchLine | null, area?: string) =>
    setChoices((old) => ({ ...old, [key]: chosen(line, area) }));

  const open = months.filter(canSave);
  const fresh = open.filter((m) => m.state !== "same");
  const matches = changedMatches(choices, saved);
  const wrong = open.filter((m) => m.difference !== null && m.difference !== 0);
  const noOwn = open.some((m) => m.own === null);
  const send = (fd: FormData) => {
    fd.set("orgSlug", place.orgSlug);
    fd.set("locationId", place.locationId);
    fd.set("month", month);
    fd.set("file", file);
    return fd;
  };
  const names = (list: string[]) =>
    list.length > NAMES_SHOWN
      ? t("andMore", {
          names: list.slice(0, NAMES_SHOWN).join(", "),
          count: list.length - NAMES_SHOWN,
        })
      : list.join(", ");

  return (
    <TintBox heading="h2" tone="peach" title={t("previewTitle")} count={t("notSaved")}>
      <BoxBody>
        <div ref={title} tabIndex={-1} className="outline-none">
          <p className="font-semibold break-words">
            {t("previewFile", { file: name, count: accounts.length, place: place.name })}
          </p>
          <p className="text-muted-foreground text-sm">
            {t(`read.${parsed.debitCredit ? "debitCredit" : mode}`)}
          </p>
        </div>
        {parsed.suspects.length ? (
          <Alert tone="warning">{t("suspects", { names: names(parsed.suspects) })}</Alert>
        ) : null}
        {parsed.unproved ? <Alert tone="warning">{t(`unproved.${parsed.unproved}`)}</Alert> : null}
        {wrong.length ? <Alert tone="warning">{t("differs")}</Alert> : null}
        {noOwn ? <Alert tone="warning">{t("noOwnTitle")}</Alert> : null}
      </BoxBody>
      <OpenRows className="rounded-none">
        {months.map((m) => (
          <ActionRow
            key={m.month}
            title={formatMonth(m.month)}
            meta={
              <>
                <p>
                  {t("monthTotal", { amount: profit(m.total - m.leftOut) })}{" "}
                  {m.own === null ? t("noOwn") : t("monthOwn", { amount: profit(m.own) })}
                </p>
                <p>
                  {t(`state.${m.state}`, { when: m.importedAt ? formatDate(m.importedAt) : "" })}
                  {m.month === now ? ` ${t("openMonth")}` : ""}
                </p>
                {m.leftOut ? <p>{t("leftOutAmount", { amount: words(m.leftOut) })}</p> : null}
              </>
            }
            word={
              m.difference === null
                ? t("notCompared")
                : m.difference !== 0
                  ? t("apart", { amount: formatPence(Math.abs(m.difference)) })
                  : parsed.unproved
                    ? t("checkPeriod")
                    : t("agrees")
            }
            alert={m.difference !== null && (m.difference !== 0 || parsed.unproved !== null)}
          />
        ))}
        {parsed.leftOut.length ? (
          <OpenRow
            title={t("leftOutTitle")}
            meta={t("leftOutHint")}
            word={t("leftOutCount", { count: parsed.leftOut.length })}
          >
            <LeftOut
              rows={parsed.leftOut.map((x) => ({
                name: x.name || t("noName"),
                why: t(`why.${x.why}`),
              }))}
            />
          </OpenRow>
        ) : null}
        {parsed.leftOutColumns.length ? (
          <OpenRow
            title={t("columnsTitle")}
            word={t("columnsCount", { count: parsed.leftOutColumns.length })}
          >
            <LeftOut
              rows={parsed.leftOutColumns.map((x) => ({
                name: x.name || t("noHeading"),
                why: t(`columnWhy.${x.why}`),
              }))}
            />
          </OpenRow>
        ) : null}
      </OpenRows>
      {parsed.months.length > 1 ? (
        <p className="border-border text-muted-foreground border-t px-5 py-4 text-sm">
          {t("match.allMonths")}
        </p>
      ) : null}
      {(
        [
          ["notMatched", (k: string) => !isSaved(k) && !isSuggested(k)],
          ["suggested", isSuggested],
          ["matched", isSaved],
        ] as const
      ).map(([group, inGroup]) => (
        <MatchRows
          key={group}
          title={t(`match.${group}`)}
          hint={t(`match.${group}Hint`)}
          accounts={accounts.filter((a) => inGroup(a.key))}
          choices={choices}
          onChange={set}
          lines={lines}
        />
      ))}
      <BoxBody>
        <p className="text-muted-foreground text-sm">{t("match.leftOutNote")}</p>
        {open.length === 0 ? (
          <Alert tone="warning" live={false}>
            {t("noneOpen")}
          </Alert>
        ) : fresh.length + matches.length === 0 ? (
          <p className="font-semibold">{t("nothingToSave")}</p>
        ) : (
          <ActionForm
            action={async (prev, fd) => {
              const body = JSON.stringify(matches);
              if (file.size + new Blob([body]).size > REQUEST_MAX)
                return { status: "error", message: t("file.tooMuch") };
              send(fd).set("choices", body);
              return importAccounts(prev, fd);
            }}
            onSuccess={close}
          >
            <input type="hidden" name="seen" value={checked.seen} />
            {fresh.length ? <p className="max-w-3xl">{t("replacesNote")}</p> : null}
            {parsed.unproved ? (
              <CheckboxTile
                name="onlyMonth"
                value="on"
                label={t("onlyMonth", { month: open.map((m) => formatMonth(m.month)).join(", ") })}
                className="self-start"
              />
            ) : null}
            {wrong.length || noOwn ? (
              <CheckboxTile name="accept" value="on" label={t("accept")} className="self-start" />
            ) : null}
            <SubmitButton className="self-start">
              {fresh.length ? t("confirm", { count: fresh.length }) : t("confirmMatches")}
            </SubmitButton>
          </ActionForm>
        )}
        <div className="flex flex-wrap items-start gap-3">
          <ActionForm action={(prev, fd) => check(prev, send(fd))} hideSuccess>
            <SubmitButton variant="outline">{t("checkAgain")}</SubmitButton>
          </ActionForm>
          <Button type="button" size="lg" variant="outline" onClick={close}>
            {tc("cancel")}
          </Button>
        </div>
      </BoxBody>
    </TintBox>
  );
}

function LeftOut({ rows }: { rows: { name: string; why: string }[] }) {
  return (
    <ul className="flex max-h-80 flex-col gap-1.5 overflow-y-auto" tabIndex={0}>
      {rows.map((r, i) => (
        <li key={i} className="flex flex-wrap justify-between gap-x-6">
          <span className="font-semibold break-words">{r.name}</span>
          <span className="text-muted-foreground">{r.why}</span>
        </li>
      ))}
    </ul>
  );
}
