"use client";

import { useRef } from "react";
import { Printer } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { recordChange } from "@/modules/food-safety/haccp/actions";

export const CHANGE_KINDS = ["dish", "supplier", "equipment", "process", "other"] as const;

export function HaccpPrintButton({ label }: { label: string }) {
  return (
    <Button
      type="button"
      variant="secondary"
      className="print:hidden"
      onClick={() => window.print()}
    >
      <Printer aria-hidden />
      {label}
    </Button>
  );
}

/** "Something changed": records a change so the plan is reviewed (shown in the Action Centre). */
export function RecordChangeDialog({
  orgSlug,
  planId,
  labels,
}: {
  orgSlug: string;
  planId: string;
  labels: {
    open: string;
    title: string;
    hint: string;
    kind: string;
    kinds: Record<(typeof CHANGE_KINDS)[number], string>;
    note: string;
    submit: string;
    cancel: string;
  };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        className="print:hidden"
        onClick={() => ref.current?.showModal()}
      >
        {labels.open}
      </Button>
      <dialog
        ref={ref}
        aria-labelledby="haccp-change-title"
        className="bg-card text-foreground m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl p-0 backdrop:bg-black/50"
      >
        <div className="flex flex-col gap-4 p-5">
          <h2 id="haccp-change-title" className="text-lg font-bold">
            {labels.title}
          </h2>
          <p className="text-muted-foreground text-sm">{labels.hint}</p>
          <ActionForm
            action={recordChange}
            className="gap-4"
            onSuccess={() => ref.current?.close()}
          >
            <input type="hidden" name="orgSlug" value={orgSlug} />
            <input type="hidden" name="planId" value={planId} />
            <Field id="haccp-change-kind" label={labels.kind}>
              <Select name="kind" defaultValue="dish" required>
                {CHANGE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {labels.kinds[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="haccp-change-note" label={labels.note}>
              <Textarea name="note" maxLength={500} rows={3} />
            </Field>
            <div className="flex flex-wrap gap-3">
              <SubmitButton>{labels.submit}</SubmitButton>
              <Button type="button" variant="ghost" onClick={() => ref.current?.close()}>
                {labels.cancel}
              </Button>
            </div>
          </ActionForm>
        </div>
      </dialog>
    </>
  );
}
