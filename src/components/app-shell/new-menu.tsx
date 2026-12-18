"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  CalendarPlus,
  ClipboardPen,
  Megaphone,
  Plus,
  SquareCheckBig,
  Thermometer,
  TriangleAlert,
  Wrench,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";
import type { NewItem, NewItemKey } from "./new-menu-items";

const ICONS: Record<NewItemKey, LucideIcon> = {
  task: SquareCheckBig,
  issue: TriangleAlert,
  fault: Wrench,
  leave: CalendarDays,
  temperature: Thermometer,
  waste: Trash2,
  handover: ClipboardPen,
  briefing: Megaphone,
  event: CalendarPlus,
};

const row =
  "text-foreground hover:bg-surface-muted flex min-h-11 w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-sm";

/**
 * "+ New" in the header (Phase A3): a disclosure listing the forms the person can open (see
 * `newItemsFor`). Links only; each form's page checks access again. Escape, a click outside
 * or opening a page closes it.
 */
export function NewMenu({
  items,
  labels,
  compact = false,
  buttonClassName,
}: {
  items: NewItem[];
  /** "New", the panel's heading, and each item's name by key. */
  labels: { button: string; heading: string; items: Record<NewItemKey, string> };
  /** The phone header's round icon button (the word is for screen readers only). */
  compact?: boolean;
  buttonClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!items.length) return null;
  return (
    <div
      ref={root}
      // On phones the panel hangs from the (sticky) header across its width, not from the button.
      className={compact ? undefined : "relative"}
      onBlur={(e) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-11 shrink-0 items-center justify-center gap-2 rounded-full text-sm font-bold",
          compact ? "w-11" : "px-4",
          buttonClassName,
        )}
      >
        <Plus className="size-5" aria-hidden />
        <span className={compact ? "sr-only" : "max-xl:sr-only"}>{labels.button}</span>
      </button>
      <div
        id={panelId}
        hidden={!open}
        className={cn(
          "bg-surface text-foreground border-border absolute top-full z-40 mt-2 rounded-md border p-2 shadow-lg",
          compact ? "inset-x-4" : "right-0 w-64 max-w-[calc(100vw-2rem)]",
        )}
      >
        <p className="text-muted-foreground px-3 pt-1 pb-2 text-xs font-semibold">
          {labels.heading}
        </p>
        <ul>
          {items.map((item) => {
            const Icon = ICONS[item.key];
            return (
              <li key={item.key}>
                <Link href={item.href} className={row} onClick={() => setOpen(false)}>
                  <Icon className="text-muted-foreground size-4.5" aria-hidden />
                  {labels.items[item.key]}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
