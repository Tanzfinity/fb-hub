"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import type { ActionResult } from "@/core/action-result";
import { formatPence } from "@/core/money";
import { SHEET_SECTIONS, type SheetSection } from "../../constants";
import { move } from "../../sheet-lines";
import { saveDraft } from "../actions";
import type { PriceItem } from "../data";
import {
  emptyLine,
  lineFrom,
  MAX_LINES,
  MAX_PAYMENTS,
  nextKey,
  sums,
  toContent,
  type DraftForm,
  type LineForm,
} from "../draft";
import type { DocumentKind } from "../types";
import { VatOptions } from "./vat-options";

/** Writing a proposal or a contract. Saving opens the check page; nothing is sent from here. */
export function DocumentEditor({
  orgSlug,
  eventId,
  kind,
  start,
  seen,
  prices,
  vatRegistered,
}: {
  orgSlug: string;
  eventId: string;
  kind: DocumentKind;
  start: DraftForm;
  /** When the draft on the page was saved; null for a new one. */
  seen: string | null;
  prices: PriceItem[];
  vatRegistered: boolean;
}) {
  const t = useTranslations("events.documents.editor");
  const [form, setForm] = useState(start);
  const [pick, setPick] = useState("");
  const set = (patch: Partial<DraftForm>) => setForm((f) => ({ ...f, ...patch }));
  const setLines = (lines: LineForm[]) => set({ lines });
  const total = sums(form, vatRegistered);

  async function save(prev: ActionResult, fd: FormData): Promise<ActionResult> {
    const r = toContent(form);
    if (!r.ok) {
      const p = r.problem;
      return {
        status: "error",
        message: t(`problems.${p.what}`, { n: "n" in p ? p.n : 0 }),
        at: Date.now(),
      };
    }
    fd.set("content", JSON.stringify(r.content));
    return saveDraft(prev, fd);
  }
  const input = (
    name:
      | "clientName"
      | "clientCompany"
      | "guests"
      | "minimum"
      | "validUntil"
      | "deposit"
      | "depositDueOn",
    rest: React.ComponentProps<typeof Input> & { hint?: string } = {},
  ) => {
    const { hint, ...props } = rest;
    return (
      <Field id={`doc-${name}`} label={t(name)} hint={hint}>
        <Input value={form[name]} onChange={(e) => set({ [name]: e.target.value })} {...props} />
      </Field>
    );
  };

  return (
    <ActionForm action={save} className="gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="seen" value={seen ?? ""} />

      <TintBox heading="h2" tone="peach" title={t("who")} description={t("whoHint")}>
        <BoxBody>
          <div className="grid gap-4 sm:grid-cols-2">
            {input("clientName", { maxLength: 120 })}
            {input("clientCompany", { maxLength: 120 })}
          </div>
          <Field id="doc-clientAddress" label={t("clientAddress")}>
            <Textarea
              rows={3}
              maxLength={400}
              value={form.clientAddress}
              onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                set({ clientAddress: e.target.value })
              }
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            {input("guests", { inputMode: "numeric" })}
            {input("minimum", { inputMode: "numeric", hint: t("minimumHint") })}
            {input("validUntil", { type: "date", hint: t("validUntilHint") })}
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
                      aria-label={t("moveUp", { n: i + 1 })}
                      disabled={i === 0}
                      onClick={() => setLines(move(form.lines, i, -1))}
                    >
                      {t("up")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t("moveDown", { n: i + 1 })}
                      disabled={i === form.lines.length - 1}
                      onClick={() => setLines(move(form.lines, i, 1))}
                    >
                      {t("down")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t("removeLine", { n: i + 1 })}
                      onClick={() => setLines(form.lines.filter((x) => x.key !== l.key))}
                    >
                      {t("remove")}
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground">{t("noLines")}</p>
          )}
          <div className="flex flex-wrap items-end gap-3">
            {prices.length ? (
              <>
                <div className="flex w-full flex-col gap-2 sm:w-80">
                  <Label htmlFor="doc-pick">{t("fromList")}</Label>
                  <Select id="doc-pick" value={pick} onChange={(e) => setPick(e.target.value)}>
                    <option value="">{t("choose")}</option>
                    {prices.map((p) => (
                      <option key={p.id} value={p.id}>
                        {t(p.per_person ? "optionPerson" : "option", {
                          name: p.name,
                          price: formatPence(p.price_pence),
                        })}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={form.lines.length >= MAX_LINES}
                  onClick={() => {
                    const item = prices.find((p) => p.id === pick);
                    if (!item) return document.getElementById("doc-pick")?.focus();
                    setLines([...form.lines, lineFrom(item, nextKey(form.lines))]);
                    setPick("");
                  }}
                >
                  {t("addPicked")}
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              disabled={form.lines.length >= MAX_LINES}
              onClick={() => setLines([...form.lines, emptyLine(nextKey(form.lines))])}
            >
              {t("addLine")}
            </Button>
          </div>
          <p aria-live="polite" className="text-lg font-bold tabular-nums">
            {t("total", { total: formatPence(total.total) })}
            {vatRegistered ? (
              <span className="text-muted-foreground ml-2 text-base font-normal">
                {t("ofWhichVat", { vat: formatPence(total.vat) })}
              </span>
            ) : null}
          </p>
        </BoxBody>
      </TintBox>

      <TintBox heading="h2" tone="cream" title={t("payments")} description={t("paymentsHint")}>
        <BoxBody>
          <div className="grid gap-4 sm:grid-cols-2">
            {input("deposit", { inputMode: "decimal" })}
            {input("depositDueOn", { type: "date" })}
          </div>
          {form.payments.map((p, i) => (
            <fieldset key={p.key} className="grid items-end gap-4 sm:grid-cols-[1fr_1fr_auto]">
              <legend className="mb-2 font-semibold">{t("payment", { n: i + 1 })}</legend>
              <Field id={`doc-pay-${p.key}`} label={t("amount")}>
                <Input
                  inputMode="decimal"
                  value={p.amount}
                  onChange={(e) =>
                    set({
                      payments: form.payments.map((x) =>
                        x.key === p.key ? { ...x, amount: e.target.value } : x,
                      ),
                    })
                  }
                />
              </Field>
              <Field id={`doc-due-${p.key}`} label={t("dueOn")}>
                <Input
                  type="date"
                  value={p.dueOn}
                  onChange={(e) =>
                    set({
                      payments: form.payments.map((x) =>
                        x.key === p.key ? { ...x, dueOn: e.target.value } : x,
                      ),
                    })
                  }
                />
              </Field>
              <Button
                type="button"
                variant="ghost"
                aria-label={t("removePayment", { n: i + 1 })}
                onClick={() => set({ payments: form.payments.filter((x) => x.key !== p.key) })}
              >
                {t("remove")}
              </Button>
            </fieldset>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            disabled={form.payments.length >= MAX_PAYMENTS}
            onClick={() =>
              set({
                payments: [
                  ...form.payments,
                  { key: nextKey(form.payments), dueOn: "", amount: "" },
                ],
              })
            }
          >
            {t("addPayment")}
          </Button>
          <Field id="doc-notes" label={t("notes")} hint={t("notesHint")}>
            <Textarea
              rows={4}
              maxLength={3000}
              value={form.notes}
              onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                set({ notes: e.target.value })
              }
            />
          </Field>
          {kind === "contract" ? <Alert live={false}>{t("termsAdded")}</Alert> : null}
        </BoxBody>
      </TintBox>
      <SubmitButton className="self-start">{t("save")}</SubmitButton>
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
  const te = useTranslations("events.sections");
  const id = (name: string) => `doc-l-${name}-${l.key}`;
  return (
    <fieldset className="grid gap-3 sm:grid-cols-12">
      <legend className="mb-2 font-semibold">{t("line", { n })}</legend>
      <div className="flex flex-col gap-1 sm:col-span-6">
        <Label htmlFor={id("name")}>{t("name")}</Label>
        <Input
          id={id("name")}
          maxLength={120}
          value={l.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1 sm:col-span-6">
        <Label htmlFor={id("note")}>{t("note")}</Label>
        <Input
          id={id("note")}
          maxLength={300}
          value={l.note}
          onChange={(e) => onChange({ note: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1 sm:col-span-3">
        <Label htmlFor={id("per")}>{t("charged")}</Label>
        <Select
          id={id("per")}
          value={l.perPerson ? "1" : "0"}
          onChange={(e) => onChange({ perPerson: e.target.value === "1" })}
        >
          <option value="1">{t("perPerson")}</option>
          <option value="0">{t("fixed")}</option>
        </Select>
      </div>
      <div className="flex flex-col gap-1 sm:col-span-2">
        <Label htmlFor={id("qty")}>{t("quantity")}</Label>
        <Input
          id={id("qty")}
          inputMode="numeric"
          disabled={l.perPerson}
          value={l.perPerson ? t("allGuests") : l.quantity}
          onChange={(e) => onChange({ quantity: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1 sm:col-span-2">
        <Label htmlFor={id("price")}>{t("price")}</Label>
        <Input
          id={id("price")}
          value={l.price}
          onChange={(e) => onChange({ price: e.target.value })}
        />
      </div>
      {vat ? (
        <div className="flex flex-col gap-1 sm:col-span-2">
          <Label htmlFor={id("vat")}>{t("vat")}</Label>
          <Select id={id("vat")} value={l.vat} onChange={(e) => onChange({ vat: e.target.value })}>
            <VatOptions current={l.vat} />
          </Select>
        </div>
      ) : null}
      <div className="flex flex-col gap-1 sm:col-span-3">
        <Label htmlFor={id("section")}>{t("section")}</Label>
        <Select
          id={id("section")}
          value={l.section}
          onChange={(e) => onChange({ section: e.target.value as SheetSection })}
        >
          {SHEET_SECTIONS.map((s) => (
            <option key={s} value={s}>
              {te(s)}
            </option>
          ))}
        </Select>
      </div>
    </fieldset>
  );
}
