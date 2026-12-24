"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label, Select } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { saveTemplate } from "../actions";
import { EVENT_TYPES, type SheetLine } from "../constants";
import type { EventField } from "../fields";
import { draftsToPayload, linesToDrafts, type LineDraft } from "../sheet-lines";
import { useMounted } from "../use-mounted";
import { SheetLinesEditor } from "./sheet-lines-editor";

/**
 * A ready-made function sheet (events managers): a name, an optional event type, starting
 * answers for the extra fields, and the lines (with prices). Applying it to a booking copies
 * these across; the template itself is never changed by a booking. The answers and lines are
 * sent from React state, so those parts (and Save) stay disabled until the page has loaded:
 * nothing typed early can be silently lost.
 */
export function TemplateEditor({
  orgSlug,
  settingsHref,
  template,
  fields,
}: {
  orgSlug: string;
  settingsHref: string;
  template: {
    id: string | null;
    name: string;
    eventType: string | null;
    fieldValues: Record<string, string>;
    lines: SheetLine[];
  };
  fields: EventField[];
}) {
  const t = useTranslations("events.settings.templates");
  const ts = useTranslations("events.sheet");
  const te = useTranslations("events");
  const router = useRouter();
  const [lines, setLines] = useState<LineDraft[]>(() => linesToDrafts(template.lines));
  const [values, setValues] = useState<Record<string, string>>(template.fieldValues);
  const ready = useMounted();
  const active = fields.filter((f) => !f.archived_at).sort((a, b) => a.position - b.position);

  const { payload, problems } = useMemo(() => {
    const built = draftsToPayload(lines);
    return {
      payload: built.lines,
      problems: built.problems.map((p) =>
        ts(p.code === "quantity" ? "problemQuantity" : "problemPrice", { line: p.line }),
      ),
    };
  }, [lines, ts]);

  return (
    <ActionForm action={saveTemplate} onSuccess={() => router.push(settingsHref)} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      {template.id ? <input type="hidden" name="templateId" value={template.id} /> : null}
      <input type="hidden" name="lines" value={JSON.stringify(payload)} />
      <input type="hidden" name="fieldValues" value={JSON.stringify(values)} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="tpl-name">{t("name")}</Label>
          <Input
            id="tpl-name"
            name="name"
            required
            minLength={2}
            maxLength={80}
            defaultValue={template.name}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="tpl-type">{t("type")}</Label>
          <Select id="tpl-type" name="eventType" defaultValue={template.eventType ?? ""}>
            <option value="">{t("anyType")}</option>
            {EVENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {te(`types.${type}`)}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {ready ? null : (
        <p className="text-muted-foreground text-sm" role="status">
          {t("loading")}
        </p>
      )}

      <fieldset
        aria-label={t("fieldValuesTitle")}
        className="min-w-0"
        disabled={!ready}
        aria-busy={!ready}
      >
        <TintBox
          heading="h2"
          tone="mauve"
          title={t("fieldValuesTitle")}
          description={t("fieldValuesHint")}
        >
          <BoxBody>
            {active.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("noFields")}</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {active.map((f) => (
                  <div key={f.id} className="flex flex-col gap-2">
                    <Label htmlFor={`tpl-field-${f.id}`}>{f.name}</Label>
                    <Input
                      id={`tpl-field-${f.id}`}
                      maxLength={500}
                      value={values[f.id] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            )}
          </BoxBody>
        </TintBox>
      </fieldset>

      <fieldset
        aria-label={ts("linesTitle")}
        className="min-w-0"
        disabled={!ready}
        aria-busy={!ready}
      >
        <TintBox
          heading="h2"
          tone="peach"
          title={ts("linesTitle")}
          count={lines.length}
          description={t("linesHint")}
        >
          <BoxBody>
            <SheetLinesEditor lines={lines} showPrices lockPriced={false} onChange={setLines} />
          </BoxBody>
        </TintBox>
      </fieldset>

      {problems.length ? (
        <Alert tone="danger">
          <ul className="list-disc pl-4">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton disabled={!ready || problems.length > 0}>{t("save")}</SubmitButton>
      </div>
    </ActionForm>
  );
}
