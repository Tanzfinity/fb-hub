"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * The "Add a shift" panel. It remembers whether the manager opened it, so it
 * stays open while they add several shifts in a row.
 */
export function AddShiftPanel({
  label,
  defaultOpen,
  id,
  tucked = false,
  children,
}: {
  label: string;
  defaultOpen: boolean;
  /** Opens when the page's address ends in #id (e.g. the phone agenda's Add shift button). */
  id?: string;
  /** On a computer, show nothing until the board's Add shift button opens it. */
  tucked?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (!id) return;
    const check = () => {
      if (window.location.hash === `#${id}`) setOpen(true);
    };
    check();
    // The address does not change when the same link is used again, so its click opens it too.
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(`a[href="#${id}"]`)) setOpen(true);
    };
    window.addEventListener("hashchange", check);
    document.addEventListener("click", click);
    return () => {
      window.removeEventListener("hashchange", check);
      document.removeEventListener("click", click);
    };
  }, [id]);
  return (
    <details
      id={id}
      className={cn(
        "bg-surface scroll-mt-24 rounded-(--radius-box) border border-(--card-edge)",
        tucked && "md:[&:not([open])]:hidden",
      )}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer p-4 font-semibold">{label}</summary>
      <div className="border-border border-t p-4">{children}</div>
    </details>
  );
}
