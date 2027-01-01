"use client";

import { FormError } from "@/components/forms/form-error";
import { useKeptForm } from "@/components/forms/use-kept-form";
import { useId, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Input, Label } from "@/components/ui/form-controls";
import { useNotice } from "@/components/forms/notices";
import type { ActionResult } from "@/core/action-result";
import type { BulkOutcome } from "@/core/bulk";
import { approveLeaveRequests } from "../actions";

export type BulkLeaveRow = { id: string; name: string; body: React.ReactNode };

/**
 * Waiting leave requests with a tick box each, "Select all", and "Approve selected (N)"
 * behind a confirmation. Each row keeps its own approve / decline / ask form (`body`);
 * the tick boxes sit outside those forms, so nothing is nested.
 */
export function BulkLeaveList({
  orgSlug,
  me,
  rows,
}: {
  orgSlug: string;
  /** The signed-in manager's name, shown in the confirmation. */
  me: string;
  rows: BulkLeaveRow[];
}) {
  const t = useTranslations("requests.bulk");
  const notice = useNotice();
  const noteId = useId();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const { state, formAction: action } = useKeptForm(async (prev: ActionResult, fd: FormData) => {
    const result = await approveLeaveRequests(prev, fd);
    if (result.status === "success") {
      if (notice && result.message) notice(result.message, result.next);
      setPicked(new Set());
      setNote("");
    }
    setConfirming(false);
    return result;
  }, {});

  // Rows that are no longer waiting (approved here or elsewhere) drop out of the selection.
  const selected = rows.filter((r) => picked.has(r.id));
  const count = selected.length;
  const all = rows.length > 0 && count === rows.length;
  const toggle = (id: string, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const send = () => {
    const fd = new FormData();
    fd.set("orgSlug", orgSlug);
    fd.set("note", note);
    for (const r of selected) fd.append("requestId", r.id);
    startTransition(() => action(fd));
  };
  const outcome = state.status === "success" ? (state.data as BulkOutcome | undefined) : undefined;
  const name = new Map(rows.map((r) => [r.id, r.name]));

  return (
    <div className="flex flex-col gap-3">
      {state.status === "error" && state.message ? (
        <FormError key={state.at}>{state.message}</FormError>
      ) : null}
      {outcome?.failed.length ? (
        <Alert tone="warning" key={state.at}>
          <p>{state.message}</p>
          <ul className="mt-1 list-disc pl-5">
            {outcome.failed.map((f) => (
              <li key={f.id}>
                {t("notApproved")}: {name.get(f.id) ?? "—"} · {f.reason}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div
        data-raised="plain"
        className="border-border bg-surface overflow-hidden rounded-(--radius-box) border"
      >
        <label className="border-border flex min-h-11 cursor-pointer items-center gap-3 border-b px-4 py-2 text-sm font-semibold">
          <input
            data-controlled={all}
            type="checkbox"
            className="accent-primary size-4"
            checked={all}
            onChange={(e) => setPicked(new Set(e.target.checked ? rows.map((r) => r.id) : []))}
          />
          {t("selectAll")}
          <span className="text-muted-foreground ml-auto font-normal" aria-live="polite">
            {t("selected", { count })}
          </span>
        </label>
        <ul className="divide-border divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex gap-3 px-4 py-4">
              <input
                data-controlled={picked.has(r.id)}
                type="checkbox"
                className="accent-primary mt-1 size-4 shrink-0"
                aria-label={t("selectOne", { name: r.name })}
                checked={picked.has(r.id)}
                onChange={(e) => toggle(r.id, e.target.checked)}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-3">{r.body}</div>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-56 flex-1 flex-col gap-1">
            <Label htmlFor={noteId}>{t("note")}</Label>
            <Input
              id={noteId}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button
            type="button"
            size="sm"
            className="h-11 sm:h-11"
            disabled={count === 0 || pending}
            aria-expanded={confirming}
            onClick={() => setConfirming(true)}
          >
            <CheckCircle2 aria-hidden />
            {t("approve", { count })}
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">{t("hint")}</p>
        {confirming && count > 0 ? (
          <div
            role="group"
            aria-label={t("approve", { count })}
            className="bg-surface-muted flex flex-wrap items-center gap-3 rounded-(--radius-box) px-4 py-3"
          >
            <p className="min-w-56 flex-1 text-sm font-semibold">
              {t("confirm", { count, name: me })}
            </p>
            <Button
              type="button"
              size="sm"
              className="h-11 sm:h-11"
              disabled={pending}
              onClick={send}
            >
              {t("yes")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-11 sm:h-11"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              {t("cancel")}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
