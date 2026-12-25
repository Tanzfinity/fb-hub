"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { ActionResult } from "@/core/action-result";
import { formatPence } from "@/core/money";
import { move } from "../../sheet-lines";
import { VatOptions } from "../../documents/components/vat-options";
import { MAX_LINES, nextKey } from "../../documents/draft";
import { saveInvoiceDraft } from "../actions";
import {
  emptyLine,
  NOT_CHOSEN,
  runningTotal,
  toContent,
  type InvoiceForm,
  type LineForm,
} from "../draft";
import type { InvoiceKind } from "../types";

type TypedText = React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>;

/** Writing an invoice or a credit note. Saving opens the check page; nothing is issued from here. */
export function InvoiceEditor({
  orgSlug,
  eventId,
  kind,
  start,
  seen,
  credits,
  vatRegistered,
  paymentDays,
}: {
  orgSlug: string;
  eventId: string;
  kind: InvoiceKind;
  start: InvoiceForm;
  /** When the draft on the page was saved; null for a new one. */
  seen: string | null;
  /** The invoice a credit note corrects. */
  credits: string | null;
  vatRegistered: boolean;
  paymentDays: number;
}) {
  const t = useTranslations("events.invoices.editor");
  const td = useTranslations("events.documents.editor");
  const [form, setForm] = useState(start);
  const set = (patch: Partial<InvoiceForm>) => setForm((f) => ({ ...f, ...patch }));
  const setLines = (lines: LineForm[]) => set({ lines });

  async function save(prev: ActionResult, fd: FormData): Promise<ActionResult> {
    const r = toContent(form, vatRegistered, credits);
    if (!r.ok)
      return {
        status: "error",
        message: t(`problems.${r.problem.what}`, { n: r.problem.n }),
        at: Date.now(),
      };
    fd.set("content", JSON.stringify(r.content));
    return saveInvoiceDraft(prev, fd);
  }
  const input = (
    name: Exclude<keyof InvoiceForm, "lines" | "notes" | "clientAddress">,
    props: React.ComponentProps<typeof Input> = {},
    hint?: string,
  ) => (
    <Field id={`inv-${name}`} label={t(name)} hint={hint}>
      <Input
        value={form[name]}
        onChange={(e: TypedText) => set({ [name]: e.target.value })}
        {...props}
      />
    </Field>
  );

  return (
    <ActionForm action={save} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="seen" value={seen ?? ""} />

      <TintBox heading="h2" tone="peach" title={t("who")}>
        <BoxBody>
          <div className="grid gap-4 sm:grid-cols-2">
            {input("clientName", { maxLength: 120 })}
            {input("clientCompany", { maxLength: 120 })}
          </div>
          <Field id="inv-clientAddress" label={t("clientAddress")}>
            <Textarea
              rows={3}
              maxLength={400}
              value={form.clientAddress}
              onChange={(e: TypedText) => set({ clientAddress: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            {input("reference", { maxLength: 60 }, t("referenceHint"))}
          </div>
        </BoxBody>
      </TintBox>

      <TintBox
        heading="h2"
        tone="mauve"
        title={t("lines")}
        count={form.lines.length || undefined}
        description={t(vatRegistered ? "linesHintVat" : "linesHint")}
      >
        <BoxBody>
          {form.lines.length ? (
            <ol className="divide-border flex flex-col divide-y">
              {form.lines.map((l, i) => (
                <li key={l.key} className="py-4 first:pt-0">
                  <LineFields
                    line={l}
                    n={i + 1}
                    vat={vatRegistered}
                    onChange={(patch) =>
                      setLines(form.lines.map((x) => (x.key === l.key ? { ...x, ...patch } : x)))
                    }
                  />
                  <div className="mt-1 flex gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={td("moveUp", { n: i + 1 })}
                      disabled={i === 0}
                      onClick={() => setLines(move(form.lines, i, -1))}
                    >
                      {td("up")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={td("moveDown", { n: i + 1 })}
                      disabled={i === form.lines.length - 1}
                      onClick={() => setLines(move(form.lines, i, 1))}
                    >
                      {td("down")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={td("removeLine", { n: i + 1 })}
                      onClick={() => setLines(form.lines.filter((x) => x.key !== l.key))}
                    >
                      {td("remove")}
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground">{td("noLines")}</p>
          )}
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            disabled={form.lines.length >= MAX_LINES}
            onClick={() => setLines([...form.lines, emptyLine(nextKey(form.lines))])}
          >
            {td("addLine")}
          </Button>
          <p aria-live="polite" className="text-lg font-bold tabular-nums">
            {td("total", { total: formatPence(runningTotal(form.lines)) })}
          </p>
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("dates")}>
        <BoxBody>
          <div className="grid gap-4 sm:grid-cols-2">
            {kind === "credit"
              ? null
              : input("dueOn", { type: "date" }, t("dueOnHint", { days: paymentDays }))}
            {vatRegistered ? input("supplyOn", { type: "date" }, t("supplyOnHint")) : null}
          </div>
          <Field
            id="inv-notes-field"
            label={t(kind === "credit" ? "reason" : "notes")}
            hint={t(kind === "credit" ? "reasonHint" : "notesHint")}
          >
            <Textarea
              rows={3}
              maxLength={2000}
              value={form.notes}
              onChange={(e: TypedText) => set({ notes: e.target.value })}
            />
          </Field>
        </BoxBody>
      </TintBox>
      <SubmitButton className="self-start">{td("save")}</SubmitButton>
    </ActionForm>
  );
}

function LineFields({
  line: l,
  n,
  vat,
  onChange,
}: {
  line: LineForm;
  n: number;
  vat: boolean;
  onChange: (patch: Partial<LineForm>) => void;
}) {
  const t = useTranslations("events.documents.editor");
  const ti = useTranslations("events.invoices.editor");
  const id = (name: string) => `inv-l-${name}-${l.key}`;
  const field = (name: "name" | "note" | "quantity" | "price", span: string, max: number) => (
    <div className={`flex flex-col gap-1 ${span}`}>
      <Label htmlFor={id(name)}>{t(name)}</Label>
      <Input
        id={id(name)}
        maxLength={max}
        inputMode={name === "quantity" ? "numeric" : undefined}
        value={l[name]}
        onChange={(e) => onChange({ [name]: e.target.value })}
      />
    </div>
  );
  return (
    <fieldset className="grid gap-3 sm:grid-cols-12">
      <legend className="mb-2 font-semibold">{t("line", { n })}</legend>
      {field("name", "sm:col-span-6", 120)}
      {field("note", "sm:col-span-6", 300)}
      {field("quantity", "sm:col-span-3", 6)}
      {field("price", "sm:col-span-3", 20)}
      {vat ? (
        <div className="flex flex-col gap-1 sm:col-span-4">
          <Label htmlFor={id("vat")}>{t("vat")}</Label>
          <Select id={id("vat")} value={l.vat} onChange={(e) => onChange({ vat: e.target.value })}>
            {l.vat === NOT_CHOSEN ? <option value={NOT_CHOSEN}>{ti("chooseRate")}</option> : null}
            <VatOptions current={l.vat === NOT_CHOSEN ? "" : l.vat} />
          </Select>
        </div>
      ) : null}
    </fieldset>
  );
}
