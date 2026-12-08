"use client";

import { useState } from "react";

/**
 * The "Add a shift" panel. It remembers whether the manager opened it, so it
 * stays open while they add several shifts in a row.
 */
export function AddShiftPanel({
  label,
  defaultOpen,
  children,
}: {
  label: string;
  defaultOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      className="bg-surface shadow-card rounded-[20px] border border-(--card-edge)"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer p-4 font-semibold">{label}</summary>
      <div className="border-border border-t p-4">{children}</div>
    </details>
  );
}
