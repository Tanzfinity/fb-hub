"use client";

import { useEffect, useState } from "react";

/**
 * The "Add a shift" panel. It remembers whether the manager opened it, so it
 * stays open while they add several shifts in a row.
 */
export function AddShiftPanel({
  label,
  defaultOpen,
  id,
  children,
}: {
  label: string;
  defaultOpen: boolean;
  /** Opens when the page's address ends in #id (e.g. the phone agenda's Add shift button). */
  id?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (!id) return;
    const check = () => {
      if (window.location.hash === `#${id}`) setOpen(true);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [id]);
  return (
    <details
      id={id}
      className="bg-surface shadow-card rounded-(--radius-box) border border-(--card-edge)"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer p-4 font-semibold">{label}</summary>
      <div className="border-border border-t p-4">{children}</div>
    </details>
  );
}
