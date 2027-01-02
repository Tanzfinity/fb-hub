"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { startTransition, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Field, Input } from "@/components/ui/form-controls";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/forms/submit-button";
import type { ActionResult } from "@/core/action-result";
import type {
  PeopleImportFileProblem,
  PeopleImportRow,
  PeopleImportStatus,
} from "@/core/people-import";
import { csvCell } from "@/lib/csv-cell";
import { confirmPeopleImport, previewPeopleImport } from "../../actions";

type Preview = { rows: PeopleImportRow[]; problems: PeopleImportFileProblem[] };
type Links = { links: { email: string; name: string | null; link: string }[] };

const TEMPLATE = [
  [
    "First name",
    "Last name",
    "Email",
    "Role",
    "Property",
    "Department",
    "Job position",
    "Start date",
  ],
  ["Ana", "Ionescu", "ana@example.com", "Team member", "", "", "", "04/01/2027"],
];

const tone: Record<PeopleImportStatus, "success" | "info" | "neutral" | "danger"> = {
  ready: "success",
  invited: "info",
  existing: "neutral",
  problem: "danger",
};

/** Offers text as a CSV file to save (UTF-8 with a BOM, so Excel reads accents). */
function saveCsv(name: string, rows: string[][]) {
  const text = "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportForm({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations("settings.people.import");
  const {
    state: preview,
    formAction: previewAction,
    formRef: previewRef,
  } = useKeptForm<ActionResult>(previewPeopleImport, {});
  const {
    state: sent,
    formAction: sendAction,
    pending: sending,
  } = useKeptForm<ActionResult>(confirmPeopleImport, {});
  // React clears the file box after a form action, so the checked file is kept here and
  // sent again on confirm (the server reads and checks it again).
  const [checkedFile, setCheckedFile] = useState<File | null>(null);
  // The list shown must be the file that will be sent: picking another file hides it.
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [changedAt, setChangedAt] = useState(0);

  const data = preview.status === "success" ? (preview.data as Preview) : null;
  const fresh = data && preview.at && checkedAt !== null && checkedAt >= changedAt;
  const links =
    sent.status === "success" && sent.at && sent.at > (preview.at ?? 0)
      ? (sent.data as Links).links
      : null;
  const count = (s: PeopleImportStatus) => data?.rows.filter((r) => r.status === s).length ?? 0;
  const toSend = count("ready") + count("invited");
  const error =
    (sent.status === "error" && (sent.at ?? 0) > (preview.at ?? 0) ? sent : null) ??
    (preview.status === "error" ? preview : null);

  if (links) {
    return (
      <div className="flex flex-col gap-4" role="status">
        <Alert tone="success">{sent.message}</Alert>
        <h3 className="font-semibold">{t("linksTitle")}</h3>
        <p className="text-muted-foreground text-sm">{t("linksHelp")}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              saveCsv(t("linksFile"), [
                ["Name", "Email", "Invitation link"],
                ...links.map((l) => [l.name ?? "", l.email, l.link]),
              ])
            }
          >
            {t("downloadLinks")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
            {t("another")}
          </Button>
        </div>
        <ul className="divide-border flex flex-col divide-y">
          {links.map((l) => (
            <li key={l.email} className="flex min-w-0 flex-col gap-1 py-3">
              <span className="font-medium break-words">{l.name ?? t("noName")}</span>
              <span className="text-muted-foreground text-sm break-all">{l.email}</span>
              <Input
                readOnly
                value={l.link}
                aria-label={`${t("linksTitle")}: ${l.email}`}
                onFocus={(e) => e.currentTarget.select()}
                className="font-mono text-sm"
              />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <form
      ref={previewRef}
      action={previewAction}
      onSubmit={(e) => {
        const f = new FormData(e.currentTarget).get("file");
        setCheckedFile(f instanceof File ? f : null);
        setCheckedAt(Date.now());
      }}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <p className="text-muted-foreground text-sm">{t("steps")}</p>
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => saveCsv(t("templateFile"), TEMPLATE)}
      >
        {t("template")}
      </Button>
      <Field id="people-import-file" label={t("file.label")}>
        <Input
          name="file"
          type="file"
          required
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={() => setChangedAt(Date.now())}
          className="h-auto py-2 file:mr-3"
        />
      </Field>
      <SubmitButton className="self-start" variant="secondary">
        {t("check")}
      </SubmitButton>

      {error?.message ? (
        <Alert tone="danger" key={error.at}>
          {error.message}
        </Alert>
      ) : null}

      {fresh && data.problems.length > 0 ? (
        <Alert tone="danger">{t(`fileProblems.${data.problems[0]}`)}</Alert>
      ) : null}

      {fresh && data.problems.length === 0 ? (
        <section aria-labelledby="people-import-preview" className="flex flex-col gap-3">
          <h3 id="people-import-preview" className="font-semibold">
            {t("previewTitle")}
          </h3>
          {checkedFile ? (
            <p className="text-muted-foreground text-sm break-all">
              {t("checkedFile", { name: checkedFile.name })}
            </p>
          ) : null}
          <p className="text-sm" role="status">
            {t("summary", {
              ready: count("ready"),
              invited: count("invited"),
              existing: count("existing"),
              problem: count("problem"),
            })}
          </p>
          {count("problem") > 0 ? (
            <p className="text-muted-foreground text-sm">{t("problemsNote")}</p>
          ) : null}
          <ul className="divide-border flex flex-col divide-y">
            {data.rows.map((r) => (
              <li key={r.line} className="flex min-w-0 flex-col gap-1 py-3">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground text-xs">
                    {t("columns.line")} {r.line}
                  </span>
                  <span className="font-medium break-words">{r.fullName ?? t("noName")}</span>
                  <Badge tone={tone[r.status]}>{t(`status.${r.status}`)}</Badge>
                </span>
                <span className="text-muted-foreground text-sm break-all">{r.email || "—"}</span>
                <span className="text-muted-foreground text-sm break-words">
                  {[
                    r.roleName,
                    [r.locationName, r.departmentName].filter(Boolean).join(" · "),
                    r.positionName,
                    r.startsOn
                      ? `${t("columns.starts")} ${r.startsOn.split("-").reverse().join("/")}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" – ")}
                </span>
                {r.issues.length > 0 ? (
                  <ul className="list-disc pl-5 text-sm text-(--danger-text)">
                    {r.issues.map((i) => (
                      <li key={i}>{t(`issues.${i}`)}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
          {toSend > 0 && checkedFile ? (
            <Button
              type="button"
              size="lg"
              className="self-start"
              disabled={sending}
              aria-busy={sending}
              onClick={() => {
                const fd = new FormData();
                fd.set("orgSlug", orgSlug);
                fd.set("file", checkedFile);
                startTransition(() => sendAction(fd));
              }}
            >
              {sending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {t("send", { count: toSend })}
            </Button>
          ) : null}
        </section>
      ) : null}
    </form>
  );
}
