"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * A row's word button ("Correct", "Edit") and what it opens on a line of its own under the row.
 * The parent is a wrapping flex row, so the button stays where it is. The content stays in the
 * page while closed, so typing is kept.
 */
export function RowPanel({
  id,
  label,
  name,
  startOpen = false,
  children,
}: {
  id: string;
  label: string;
  /** Read out after the label: whose row it is. */
  name: string;
  startOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className="px-3"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>
          {label}
          <span className="sr-only">, {name}</span>
        </span>
      </Button>
      <div id={id} hidden={!open} className="basis-full">
        {children}
      </div>
    </>
  );
}
