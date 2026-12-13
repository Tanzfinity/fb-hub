"use client";

import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import styles from "./header.module.css";

/**
 * A button that shows and hides a panel of links (the header's dropdowns and the phone menu).
 * Closes on Escape (focus returns to the button), on a press outside, and when a link inside is
 * followed.
 */
export function MenuButton({
  label,
  closeLabel,
  kind,
  children,
}: {
  label: string;
  /** Accessible name while open (phone menu only). */
  closeLabel?: string;
  kind: "dropdown" | "phone";
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    }
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div ref={root} className={kind === "phone" ? styles.phoneMenu : styles.dropdown}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={kind === "phone" ? (open ? (closeLabel ?? label) : label) : undefined}
        className={kind === "phone" ? styles.phoneButton : styles.navButton}
        onClick={() => setOpen((v) => !v)}
      >
        {kind === "phone" ? (
          open ? (
            <X aria-hidden className="size-6" />
          ) : (
            <Menu aria-hidden className="size-6" />
          )
        ) : (
          <>
            {label}
            <ChevronDown aria-hidden className={styles.chevron} data-open={open} />
          </>
        )}
      </button>
      <div
        id={id}
        hidden={!open}
        className={kind === "phone" ? styles.phonePanel : styles.panel}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        {children}
      </div>
    </div>
  );
}
