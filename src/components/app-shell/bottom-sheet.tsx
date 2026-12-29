"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A phone bottom sheet (approved boards FINAL-phone-more and FINAL-phone-areas, owner 12/12/2026):
 * a modal <dialog> that rises from the foot of the screen with a grab handle. Escape, the sheet's
 * own close button and a tap on the dimmed page close it; focus stays inside while it is open.
 */
export function BottomSheet({
  id,
  open,
  onClose,
  labelledBy,
  className,
  children,
}: {
  id?: string;
  open: boolean;
  onClose: () => void;
  /** The id of the sheet's heading. */
  labelledBy: string;
  /** Extra classes, such as an `area-<key>` colour class. */
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal?.();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      id={id}
      aria-labelledby={labelledBy}
      onClose={onClose}
      onClick={(e) => {
        // A tap on the dimmed page (the dialog box itself, outside the sheet) closes it.
        if (e.target === e.currentTarget) onClose();
      }}
      className={cn(
        "bg-surface text-foreground fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-3xl p-0 shadow-[0_-12px_40px_var(--sheet-shadow)] backdrop:bg-[var(--sheet-backdrop,rgb(63_36_52/0.45))] backdrop:backdrop-blur-[2px] md:hidden",
        className,
      )}
    >
      <div className="px-3 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div aria-hidden className="bg-border mx-auto mb-2 h-1.5 w-10 rounded-full" />
        {children}
      </div>
    </dialog>
  );
}
