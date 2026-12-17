"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pin } from "lucide-react";
import {
  PhoneCustomiseBody,
  type PhoneCustomiseLabels,
} from "@/app/app/[orgSlug]/_dashboard/phone-customise";
import { resetPreference, savePreference } from "@/core/workspace-prefs-actions";
import { MAX_PINS, PINS_SURFACE } from "./pins";

/**
 * "Customise pins" (Phase A1, owner 17/12/2026): a small button at the end of the pinned pages
 * that opens a dialog to choose up to six pages and their order, saved for this person only. The
 * list holds only pages the menu already offers them; the shell drops anything else when it reads
 * the saved keys back (pinsFor).
 */
export function PinsEditor({
  orgSlug,
  pages,
  selected: initial,
  labels,
}: {
  orgSlug: string;
  /** The pages the person may pin, by pin key, in menu order. */
  pages: { key: string; name: string }[];
  /** The keys pinned now, in order. */
  selected: string[];
  labels: PhoneCustomiseLabels;
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(initial);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const titleId = useId();

  const run = (fn: () => Promise<{ status?: string }>) =>
    startTransition(async () => {
      const result = await fn().catch(() => ({ status: "error" }));
      if (result.status === "success") {
        ref.current?.close();
        router.refresh();
      } else setError(true);
    });

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={labels.open}
        title={labels.open}
        onClick={() => {
          setSelected(initial);
          setError(false);
          ref.current?.showModal();
        }}
        className="flex size-10 shrink-0 items-center justify-center rounded-xl text-white hover:bg-white/15"
      >
        <Pin aria-hidden className="size-4" />
      </button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        className="bg-surface text-foreground border-border m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border p-0 shadow-xl backdrop:bg-black/40"
      >
        <div className="max-h-[85vh] overflow-y-auto p-4">
          <PhoneCustomiseBody
            titleId={titleId}
            cards={pages}
            selected={selected}
            max={MAX_PINS}
            labels={labels}
            pending={pending}
            error={error}
            onChange={setSelected}
            onSave={() =>
              run(() =>
                savePreference({ orgSlug, surface: PINS_SURFACE, doc: { order: selected } }),
              )
            }
            onReset={() => run(() => resetPreference({ orgSlug, surface: PINS_SURFACE }))}
            onClose={() => ref.current?.close()}
          />
        </div>
      </dialog>
    </>
  );
}
