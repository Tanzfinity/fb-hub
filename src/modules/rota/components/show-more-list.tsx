"use client";

import { useState, type ReactNode } from "react";

/** Shows the first `limit` rows; an underlined text button reveals the rest. */
export function ShowMoreList({
  items,
  limit,
  moreLabel,
  lessLabel,
  className,
}: {
  items: { key: string; node: ReactNode }[];
  limit: number;
  moreLabel: string;
  lessLabel: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, limit);
  return (
    <>
      <ul className={className}>
        {shown.map((i) => (
          <li key={i.key}>{i.node}</li>
        ))}
      </ul>
      {items.length > limit ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="text-primary inline-flex min-h-11 items-center self-start text-sm font-semibold underline underline-offset-4 hover:no-underline"
        >
          {open ? lessLabel : moreLabel}
        </button>
      ) : null}
    </>
  );
}
