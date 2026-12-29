"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Select } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import type { HrKind } from "@/core/integrations/hr/shape";
import { makePartnerFile, sendNow } from "../actions";

export type SourceOption = { id: string; label: string };

/** Hands a file to the browser to save. It never has an address. */
function save(file: { name: string; type: string; text: string }) {
  const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function SaveButton({ label, file }: { label: string; file: Parameters<typeof save>[0] }) {
  return (
    <Button type="button" size="md" variant="secondary" onClick={() => save(file)}>
      {label}
    </Button>
  );
}

/** The tick "they deleted the earlier ones" shows only after the database asked for it. */
function useBefore(action: (s: ActionResult, fd: FormData) => Promise<ActionResult>) {
  const [before, setBefore] = useState(false);
  const run = async (state: ActionResult, fd: FormData) => {
    const result = await action(state, fd);
    setBefore((result.data as { before?: boolean } | undefined)?.before === true);
    return result;
  };
  return [before, run] as const;
}

function SourceField({ id, kind, sources }: { id: string; kind: HrKind; sources: SourceOption[] }) {
  const t = useTranslations("hr.partners");
  return (
    <Field id={id} label={t(`source.${kind}`)}>
      <Select name="source" required defaultValue={sources[0]?.id}>
        {sources.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function SendForm({
  slug,
  kind,
  connectionId,
  practice,
  sources,
}: {
  slug: string;
  kind: HrKind;
  connectionId: string;
  practice: boolean;
  sources: SourceOption[];
}) {
  const t = useTranslations("hr.partners");
  const [before, run] = useBefore(sendNow);
  if (!practice && !sources.length) return <p>{t(`noSource.${kind}`)}</p>;
  return (
    <ActionForm action={run}>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="connectionId" value={connectionId} />
      {practice ? null : <SourceField id={`send-${connectionId}`} kind={kind} sources={sources} />}
      {before ? <CheckboxTile name="again" value="on" label={t("theyDeleted")} /> : null}
      <SubmitButton className="self-start max-md:w-full">
        {t(practice ? "sendPractice" : "send")}
      </SubmitButton>
    </ActionForm>
  );
}

export function MakeFileForm({
  slug,
  kind,
  sources,
}: {
  slug: string;
  kind: HrKind;
  sources: SourceOption[];
}) {
  const t = useTranslations("hr.partners");
  const [before, run] = useBefore(async (state, fd) => {
    const result = await makePartnerFile(state, fd);
    if (result.status === "success" && result.data) save(result.data as Parameters<typeof save>[0]);
    // The words of the file stay out of the form's memory.
    return result.status === "success" ? { ...result, data: undefined } : result;
  });
  if (!sources.length) return <p>{t(`noSource.${kind}`)}</p>;
  return (
    <ActionForm action={run} className="md:max-w-3xl">
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="kind" value={kind} />
      <div className="grid gap-4 md:grid-cols-2">
        <SourceField id={`file-${kind}`} kind={kind} sources={sources} />
        <Field id={`format-${kind}`} label={t("format")}>
          <Select name="format" defaultValue="csv">
            <option value="csv">{t("csv")}</option>
            <option value="json">{t("json")}</option>
          </Select>
        </Field>
      </div>
      {before ? <CheckboxTile name="again" value="on" label={t("theyDeleted")} /> : null}
      <SubmitButton className="self-start max-md:w-full">{t("makeFile")}</SubmitButton>
    </ActionForm>
  );
}
