"use client";

import { useFormStatus } from "react-dom";
import { Check } from "lucide-react";
import { ActionForm } from "@/components/forms/action-form";
import { cn } from "@/lib/utils";
import { setPrepTaskStatus } from "../actions";

/** The tick box at the start of a prep row, as in the approved Kitchen picture. */
export function TickMark({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-[22px] shrink-0 items-center justify-center rounded-[3px] border",
        done ? "border-cta bg-cta text-cta-foreground" : "border-input bg-surface",
      )}
    >
      {done ? <Check className="size-4" strokeWidth={3} /> : null}
    </span>
  );
}

/** Ticks a prep task done, or back to do: the same action as the prep list has always used. */
export function PrepTick({
  orgSlug,
  taskId,
  done,
  label,
}: {
  orgSlug: string;
  taskId: string;
  done: boolean;
  /** "Mark Chicken stock as Done". */
  label: string;
}) {
  return (
    <ActionForm action={setPrepTaskStatus} hideSuccess className="shrink-0 gap-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="status" value={done ? "to_do" : "done"} />
      <TickButton done={done} label={label} />
    </ActionForm>
  );
}

function TickButton({ done, label }: { done: boolean; label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      aria-pressed={done}
      aria-label={label}
      className="-mx-[11px] flex size-11 items-center justify-center rounded-md disabled:opacity-50"
    >
      <TickMark done={done} />
    </button>
  );
}
