"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { move } from "../../sheet-lines";
import { saveTerms } from "../actions";
import { nextKey } from "../draft";

type Section = { heading: string; text: string };

/** The business's own terms. Taventra gives empty headings only, never wording. */
export function TermsEditor({
  orgSlug,
  locationId,
  sections,
}: {
  orgSlug: string;
  locationId: string;
  sections: Section[];
}) {
  const t = useTranslations("events.sales.terms");
  const [rows, setRows] = useState(() => sections.map((s, i) => ({ ...s, key: i + 1 })));
  const change = (key: number, patch: Partial<Section>) =>
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function save(prev: ActionResult, fd: FormData): Promise<ActionResult> {
    const n = rows.findIndex((r) => !r.heading.trim() || !r.text.trim()) + 1;
    if (n) return { status: "error", message: t("unfinished", { n }), at: Date.now() };
    fd.set("sections", JSON.stringify(rows.map(({ heading, text }) => ({ heading, text }))));
    return saveTerms(prev, fd);
  }
  return (
    <ActionForm action={save}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="locationId" value={locationId} />
      <ol className="divide-border flex flex-col divide-y">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-col gap-3 py-4 first:pt-0">
            <Field id={`term-h-${r.key}`} label={t("heading", { n: i + 1 })}>
              <Input
                maxLength={120}
                value={r.heading}
                onChange={(e) => change(r.key, { heading: e.target.value })}
              />
            </Field>
            <Field id={`term-t-${r.key}`} label={t("text", { n: i + 1 })}>
              <Textarea
                rows={5}
                maxLength={5000}
                value={r.text}
                onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  change(r.key, { text: e.target.value })
                }
              />
            </Field>
            <div className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={i === 0}
                aria-label={t("moveUp", { n: i + 1 })}
                onClick={() => setRows(move(rows, i, -1))}
              >
                {t("up")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={rows.length === 1}
                aria-label={t("removeNamed", { n: i + 1 })}
                onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
              >
                {t("remove")}
              </Button>
            </div>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{t("save")}</SubmitButton>
        <Button
          type="button"
          variant="secondary"
          disabled={rows.length >= 20}
          onClick={() => setRows([...rows, { key: nextKey(rows), heading: "", text: "" }])}
        >
          {t("add")}
        </Button>
      </div>
    </ActionForm>
  );
}
