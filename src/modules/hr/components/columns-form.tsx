"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { headingsFrom, MAX_COLUMNS, type PayrollColumn } from "@/core/integrations/payroll/columns";
import type { PayLayout } from "../pay-run";
import { savePayLayout } from "../pay-run-actions";
import { FIGURE_LABELS } from "../payroll-file";

type Row = PayrollColumn & { id: number };

/** Headings in order, and which figure goes under each. A file is read here in the browser and never sent. */
export function ColumnsForm({
  orgSlug,
  layout,
  canEdit,
}: {
  orgSlug: string;
  layout: PayLayout;
  canEdit: boolean;
}) {
  const t = useTranslations("hr.payRun");
  const tp = useTranslations("hr.payroll");
  const next = useRef(1000);
  const [rows, setRows] = useState<Row[]>(() =>
    (layout?.columns ?? []).map((c, i) => ({ ...c, id: i })),
  );
  const [read, setRead] = useState<number | null>(null);
  const set = (id: number, change: Partial<PayrollColumn>) =>
    setRows((r) => r.map((c) => (c.id === id ? { ...c, ...change } : c)));
  async function copy(file: File | undefined) {
    if (!file) return;
    // The first lines are enough for the headings.
    const headings = headingsFrom(await file.slice(0, 200_000).text());
    setRead(headings.length);
    if (headings.length)
      setRows(headings.map((heading) => ({ heading, key: "", id: next.current++ })));
  }
  return (
    <>
      {canEdit ? (
        <TintBox heading="h2" tone="peach" title={t("copy")} description={t("columnsHint")}>
          <BoxBody>
            <Field id="copy-file" label={t("copy")} hint={t("copyHint")}>
              <Input
                type="file"
                accept=".csv,.txt,.tsv,text/csv,text/plain"
                onChange={(e) => void copy(e.target.files?.[0])}
                className="py-2"
              />
            </Field>
            {read === null ? null : (
              <Alert tone={read ? "success" : "warning"}>
                {read ? t("copied", { n: read }) : t("copyNone")}
              </Alert>
            )}
          </BoxBody>
        </TintBox>
      ) : (
        <Alert tone="info" live={false}>
          {t("readOnly")}
        </Alert>
      )}
      <TintBox heading="h2" tone="mauve" title={t("columnsTitle")} count={rows.length}>
        <BoxBody>
          <ActionForm action={savePayLayout}>
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="seen" value={layout?.updated_at ?? ""} />
            <input
              type="hidden"
              name="columns"
              value={JSON.stringify(rows.map(({ heading, key }) => ({ heading, key })))}
            />
            <ol className="flex flex-col gap-4">
              {rows.map((c, i) => (
                <li key={c.id} className="flex flex-col gap-3 md:flex-row md:items-end">
                  <div className="min-w-0 flex-1">
                    <Field id={`heading-${c.id}`} label={t("heading", { n: i + 1 })}>
                      <Input
                        value={c.heading}
                        maxLength={80}
                        required
                        disabled={!canEdit}
                        onChange={(e) => set(c.id, { heading: e.target.value })}
                      />
                    </Field>
                  </div>
                  <div className="min-w-0 flex-1">
                    <Field id={`figure-${c.id}`} label={t("figure")}>
                      <Select
                        value={c.key}
                        disabled={!canEdit}
                        onChange={(e) => set(c.id, { key: e.target.value as PayrollColumn["key"] })}
                      >
                        <option value="">{t("empty")}</option>
                        {FIGURE_LABELS.map((f) => (
                          <option key={f.key} value={f.key}>
                            {tp(f.label as "csvName")}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  {canEdit ? (
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={i === 0}
                        aria-label={t("up", { n: i + 1 })}
                        onClick={() =>
                          setRows((r) => {
                            const copyOf = [...r];
                            copyOf.splice(i - 1, 2, r[i]!, r[i - 1]!);
                            return copyOf;
                          })
                        }
                      >
                        {t("upWord")}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        aria-label={t("remove", { n: i + 1 })}
                        onClick={() => setRows((r) => r.filter((x) => x.id !== c.id))}
                      >
                        {t("removeWord")}
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
            {canEdit ? (
              <div className="flex flex-wrap gap-3 max-md:flex-col">
                <SubmitButton disabled={!rows.length && !layout}>
                  {rows.length || !layout ? t("save") : t("ordinary")}
                </SubmitButton>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={rows.length >= MAX_COLUMNS}
                  onClick={() =>
                    setRows((r) => [...r, { heading: "", key: "", id: next.current++ }])
                  }
                >
                  {t("add")}
                </Button>
                {rows.length && layout ? (
                  <Button type="button" variant="ghost" onClick={() => setRows([])}>
                    {t("clear")}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </ActionForm>
        </BoxBody>
      </TintBox>
    </>
  );
}
