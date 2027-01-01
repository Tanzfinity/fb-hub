"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { ActionResult } from "@/core/action-result";
import { formatDate } from "@/core/time";
import { orLost } from "../lost";
import { firstName, type Reader, type Report } from "../shared";
import { chooseReader, readWithCode, replyToReport, type WhichReport } from "../speak-up-actions";

/** One report as the person who sent it sees it: the messages, how far it is, and a box to answer. */
function ReportThread({
  orgSlug,
  report,
  which,
  readers,
  onChanged,
}: {
  orgSlug: string;
  report: Report;
  which: WhichReport;
  readers: Reader[];
  /** With a code: read it again, because there is no page to refresh. */
  onChanged?: () => Promise<void>;
}) {
  const t = useTranslations("hr.speakUp");
  const ta = useTranslations("actions");
  const [text, setText] = useState("");
  const [reader, setReader] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const key = "id" in which ? which.id : "code";

  function run(call: () => Promise<ActionResult>, after: () => void) {
    setSaid(null);
    start(async () => {
      const result = await orLost(call(), t("errors.lost"), ta);
      const ok = result.status === "success";
      if (ok) {
        after();
        await onChanged?.();
      }
      setSaid({ ok, text: result.message ?? t("errors.details") });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="divide-border flex flex-col divide-y">
        {report.messages.map((m, i) => (
          <li key={i} className="py-2.5 first:pt-0">
            <p className="font-semibold">
              {formatDate(m.on)}, {m.mine ? t("mine.you") : (m.by ?? t("mine.somebody"))}
            </p>
            <p className="break-words whitespace-pre-line">{m.text}</p>
          </li>
        ))}
      </ul>
      {report.read_by_nobody ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => chooseReader(orgSlug, which, reader),
              () => setReader(""),
            );
          }}
        >
          <Alert tone="warning" live={false} title={t("mine.nobody")}>
            {t("mine.nobodyHint")}
          </Alert>
          {readers.length ? (
            <>
              <Field id={`reader-${key}`} label={t("reader.title")}>
                <Select value={reader} onChange={(e) => setReader(e.target.value)} required>
                  <option value="">{t("mine.choose")}</option>
                  {readers.map((r) => (
                    <option key={r.user_id} value={r.user_id}>
                      {r.name}, {r.role}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button type="submit" className="self-start" disabled={pending || !reader}>
                {t("mine.give")}
              </Button>
            </>
          ) : null}
        </form>
      ) : null}
      {report.state === "closed" ? (
        <p>{t("mine.closedHint")}</p>
      ) : (
        <form
          autoComplete="off"
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => replyToReport(orgSlug, which, text),
              () => setText(""),
            );
          }}
        >
          <Field id={`reply-${key}`} label={t("mine.reply")}>
            <Textarea
              rows={3}
              required
              minLength={2}
              maxLength={8000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <Button type="submit" className="self-start" disabled={pending}>
            {t("mine.send")}
          </Button>
        </form>
      )}
      {said ? <Alert tone={said.ok ? "success" : "danger"}>{said.text}</Alert> : null}
    </div>
  );
}

function useStateWord() {
  const t = useTranslations("hr.speakUp");
  const ta = useTranslations("actions");
  return (r: Report) =>
    r.read_by_nobody
      ? t("states.nobody")
      : r.state === "sent"
        ? t("states.sent", { name: firstName(r.reader) })
        : t(`states.${r.state}`);
}

/** What this person sent with their name. */
export function MyReports({
  orgSlug,
  reports,
  readers,
}: {
  orgSlug: string;
  reports: Report[];
  readers: Reader[];
}) {
  const t = useTranslations("hr.speakUp");
  const ta = useTranslations("actions");
  const word = useStateWord();
  return (
    <TintBox heading="h2" tone="cream" title={t("mine.title")} count={reports.length}>
      <OpenRows>
        {reports.map((r) => (
          <OpenRow
            key={r.id}
            phoneFit
            title={t(`kinds.${r.kind}`)}
            meta={t("mine.sentOn", { date: formatDate(r.sent_on) })}
            word={word(r)}
            alert={r.read_by_nobody}
          >
            <ReportThread orgSlug={orgSlug} report={r} which={{ id: r.id! }} readers={readers} />
          </OpenRow>
        ))}
      </OpenRows>
    </TintBox>
  );
}

/** Reading a report without a name. The code and the report stay in this page and nowhere else. */
export function ReadWithCode({ orgSlug, readers }: { orgSlug: string; readers: Reader[] }) {
  const t = useTranslations("hr.speakUp");
  const ta = useTranslations("actions");
  const word = useStateWord();
  const [code, setCode] = useState("");
  const [open, setOpen] = useState<{ report: Report; code: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function load(value: string) {
    const result = await orLost(readWithCode(orgSlug, value), t("errors.lost"), ta);
    if (result.status !== "success") {
      setOpen(null);
      setError(result.message ?? t("code.wrong"));
      return;
    }
    setOpen({ report: result.data as Report, code: value });
    setCode("");
  }

  return (
    <TintBox heading="h2" tone="mauve" title={t("code.title")}>
      <BoxBody>
        {open ? (
          <>
            <p className="font-semibold">
              {t(`kinds.${open.report.kind}`)}, {formatDate(open.report.sent_on)}:{" "}
              {word(open.report)}
            </p>
            <ReportThread
              orgSlug={orgSlug}
              report={open.report}
              which={{ code: open.code }}
              readers={readers}
              onChanged={() => load(open.code)}
            />
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() => setOpen(null)}
            >
              {t("code.close")}
            </Button>
          </>
        ) : (
          <form
            autoComplete="off"
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(() => load(code));
            }}
          >
            <Field id="report-code" label={t("code.label")}>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                maxLength={60}
                spellCheck={false}
                autoCapitalize="characters"
                className="font-mono"
              />
            </Field>
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Button type="submit" variant="secondary" className="self-start" disabled={pending}>
              {t("code.open")}
            </Button>
          </form>
        )}
      </BoxBody>
    </TintBox>
  );
}
