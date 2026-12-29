"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import type { HrKind } from "@/core/integrations/hr/shape";
import { bringIn, type BroughtIn } from "../actions";
import { MAX_FILE_BYTES, readPartnerFile } from "../files";

/** Rows a request carries: well inside what one request may hold. */
const PART = 1000;
const SHOWN = 20;

/** Reads a file here in the browser and sends its rows, never the file. Nothing changes until somebody accepts it. */
export function BringInForm({ slug, kind }: { slug: string; kind: HrKind }) {
  const t = useTranslations("hr.partners");
  const [result, setResult] = useState<(BroughtIn & { ignored: number }) | null>(null);

  const run = async (_: ActionResult, fd: FormData): Promise<ActionResult> => {
    setResult(null);
    const file = fd.get("file");
    if (!(file instanceof File) || file.size > MAX_FILE_BYTES)
      return { status: "error", message: t("fileProblem.tooBig") };
    const read = readPartnerFile(new Uint8Array(await file.arrayBuffer()), kind);
    if (!read.ok) return { status: "error", message: t(`fileProblem.${read.problem}`) };
    const sum: BroughtIn & { ignored: number } = {
      new: 0,
      known: 0,
      answered: 0,
      refused: [],
      ignored: read.ignored,
    };
    for (let i = 0; i < read.rows.length; i += PART) {
      const part = await bringIn({
        orgSlug: slug,
        kind,
        business: read.business,
        batch: read.batch,
        rows: read.rows.slice(i, i + PART),
      });
      if (part.status !== "success") {
        // What was read before stays, and reading the file again counts nothing twice.
        if (i > 0) setResult(sum);
        return part;
      }
      const got = part.data as BroughtIn;
      sum.new += got.new;
      sum.known += got.known;
      sum.answered += got.answered;
      sum.refused.push(...got.refused.map((r) => ({ ...r, row: r.row + i })));
    }
    setResult(sum);
    return { status: "success", at: Date.now() };
  };

  return (
    <>
      <ActionForm action={run} hideSuccess className="md:max-w-3xl">
        <Field id={`in-${kind}`} label={t("chooseFile")} hint={t("chooseFileHint")}>
          <Input
            type="file"
            name="file"
            required
            accept=".csv,.json,text/csv,application/json"
            className="h-auto py-2 file:mr-3"
          />
        </Field>
        <SubmitButton variant="secondary" className="self-start max-md:w-full">
          {t("readFile")}
        </SubmitButton>
      </ActionForm>
      {result ? (
        <Alert
          tone={result.refused.length ? "warning" : "success"}
          title={t("readTitle", { n: result.new })}
        >
          <ul className="list-disc pl-5">
            {result.answered ? <li>{t("readAnswered", { n: result.answered })}</li> : null}
            {result.known ? <li>{t("readKnown", { n: result.known })}</li> : null}
            {result.ignored ? <li>{t("readIgnored", { n: result.ignored })}</li> : null}
            {result.refused.slice(0, SHOWN).map((r) => (
              <li key={r.row}>
                {t("readRow", { row: r.row, why: t(`rowProblem.${r.code}` as "rowProblem.date") })}
              </li>
            ))}
            {result.refused.length > SHOWN ? (
              <li>{t("readMore", { n: result.refused.length - SHOWN })}</li>
            ) : null}
          </ul>
        </Alert>
      ) : null}
    </>
  );
}
