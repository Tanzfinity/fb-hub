"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterPages, jumpPopup, type JumpItem } from "./jump-filter";
import { recentHrefs, recentItems } from "./recent-pages";

export type JumpBoxLabels = {
  label: string;
  placeholder: string;
  shortcut: string;
  shortcutApple: string;
  /** "Search everything for “{q}”": a template, filled in here. */
  searchFor: string;
  noPages: string;
  /** The group name beside recently visited pages ("Recent"). */
  recent?: string;
};

const noSubscribe = () => () => {};
const isApple = () => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

/** True when a key press is meant for another field, so Ctrl/Cmd K is left alone. */
function typingElsewhere(target: EventTarget | null, own: HTMLElement | null) {
  if (!(target instanceof HTMLElement) || target === own) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * "Jump to a page or search": a combobox (ARIA 1.2) listing matching pages
 * from the menu, with a last option to search everything. Without JavaScript
 * it is a plain search form. Ctrl K (Cmd K on Apple devices) focuses it.
 */
export function JumpBox({
  items,
  searchAction,
  labels,
  className,
  onNavigate,
  recentKey,
}: {
  items: JumpItem[];
  /** The business whose recently visited pages to offer before anything is typed. */
  recentKey?: string;
  searchAction: string;
  labels: JumpBoxLabels;
  className?: string;
  /** Called when a page is chosen (the search popover closes itself). */
  onNavigate?: () => void;
}) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const apple = useSyncExternalStore(noSubscribe, isApple, () => false);

  const [recent, setRecent] = useState<JumpItem[]>([]);
  const query = q.trim();
  const pages = query ? filterPages(items, query) : recent;
  const options: { key: string; label: string; group?: string; href?: string }[] = [
    ...pages.map((p) => ({
      key: p.href,
      label: p.label,
      group: query ? p.group : (labels.recent ?? p.group),
      href: p.href,
    })),
    ...(query.length >= 2
      ? [{ key: "search", label: labels.searchFor.replace("{q}", query) }]
      : []),
  ];
  const { showPopup, expanded } = jumpPopup(open, query, options.length);
  const current = expanded ? Math.min(active, options.length - 1) : -1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "k") return;
      if (typingElsewhere(e.target, input.current)) return;
      // Hidden below md: leave the browser's own shortcut alone there.
      if (!input.current || input.current.offsetParent === null) return;
      e.preventDefault();
      input.current.focus();
      input.current.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const close = () => {
    setOpen(false);
    setActive(0);
  };

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return form.current?.requestSubmit();
    if (!option.href) return form.current?.requestSubmit();
    close();
    setQ("");
    input.current?.blur();
    onNavigate?.();
    router.push(option.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!options.length) return;
      e.preventDefault();
      if (!expanded) {
        setOpen(true);
        setActive(e.key === "ArrowDown" ? 0 : options.length - 1);
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + options.length) % options.length);
    } else if (e.key === "Enter") {
      if (expanded && current >= 0) {
        e.preventDefault();
        choose(current);
      }
    } else if (e.key === "Escape") {
      if (expanded || showPopup) {
        e.preventDefault();
        close();
      } else if (q) {
        e.preventDefault();
        setQ("");
      }
    }
  };

  return (
    <form
      ref={form}
      action={searchAction}
      role="search"
      className={cn("relative w-full md:w-[360px]", className)}
      onSubmit={() => close()}
    >
      <label htmlFor={inputId} className="sr-only">
        {labels.label}
      </label>
      <Search
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2"
        aria-hidden
      />
      <input
        ref={input}
        id={inputId}
        name="q"
        type="search"
        role="combobox"
        autoComplete="off"
        minLength={2}
        maxLength={80}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={current >= 0 ? `${listId}-${current}` : undefined}
        placeholder={labels.placeholder}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => {
          // Read on focus: kept in this browser only (recent-pages.ts).
          if (recentKey) setRecent(recentItems(items, recentHrefs(recentKey)));
          setOpen(true);
        }}
        onBlur={close}
        onKeyDown={onKeyDown}
        className="border-input bg-surface placeholder:text-muted-foreground focus-visible:border-primary h-11 w-full rounded-full border pr-18 pl-11 text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd
        aria-hidden
        className="border-border text-muted-foreground pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 rounded-md border px-1.5 font-sans text-xs leading-5 font-bold"
      >
        {apple ? labels.shortcutApple : labels.shortcut}
      </kbd>
      <div
        className={cn(
          "bg-surface border-border absolute inset-x-0 top-full z-30 mt-2 rounded-md border p-1.5 shadow-lg",
          !showPopup && "hidden",
        )}
      >
        <ul id={listId} role="listbox" aria-label={labels.label} hidden={!expanded}>
          {options.map((option, i) => (
            <li
              key={option.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => setActive(i)}
              onClick={() => choose(i)}
              className={cn(
                "flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-full px-3.5 py-2 text-sm",
                i === current && "bg-tint text-tint-foreground",
                !option.href && "font-semibold",
              )}
            >
              <span className="min-w-0 truncate">{option.label}</span>
              {option.group ? (
                <span
                  className={cn(
                    "shrink-0 text-xs",
                    i === current ? "text-tint-foreground" : "text-muted-foreground",
                  )}
                >
                  {option.group}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {showPopup && query.length >= 2 && pages.length === 0 ? (
          <p className="text-muted-foreground px-3 py-2 text-sm">{labels.noPages}</p>
        ) : null}
      </div>
    </form>
  );
}

/**
 * The desktop top bar's search: a round 44px button disclosing the same jump
 * box in a popover. Ctrl K (Cmd K) opens it and focuses the field; Escape or a
 * click outside closes it and Escape returns focus to the button.
 */
export function SearchPopover({
  buttonLabel,
  boxText,
  className,
  buttonClassName,
  size,
  ...box
}: {
  buttonLabel: string;
  /** "large": the 12b header's search (owner, 17/12/2026): full width, 56 px, words always shown. */
  size?: "large";
  /** The words shown in the closed box ("Search…"), from lg up; below that it is an icon. */
  boxText: string;
  className?: string;
  /** Replaces the clear glass on the button (the header band passes `band-control`). */
  buttonClassName?: string;
  items: JumpItem[];
  searchAction: string;
  labels: JumpBoxLabels;
  recentKey?: string;
}) {
  const [open, setOpen] = useState(false);
  const large = size === "large";
  const apple = useSyncExternalStore(noSubscribe, isApple, () => false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Ctrl/Cmd K while closed; once open, the jump box's own shortcut takes over.
  useEffect(() => {
    if (open) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "k") return;
      if (typingElsewhere(e.target, null)) return;
      if (!button.current || button.current.offsetParent === null) return;
      e.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLInputElement>("input[name=q]")?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      // The jump box uses Escape first to close its list or clear the field.
      if (e.key !== "Escape" || e.defaultPrevented) return;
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

  return (
    <div
      ref={root}
      className={cn("relative", className)}
      onBlur={(e) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={buttonLabel}
        title={buttonLabel}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          large
            ? "flex h-14 w-full items-center justify-start gap-3 px-5"
            : "flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full lg:w-60 lg:justify-start lg:px-4",
          buttonClassName ?? "glass-button text-foreground",
        )}
      >
        <Search className={cn("shrink-0", large ? "size-5" : "size-4.5")} aria-hidden />
        <span
          className={cn(
            "text-muted-foreground min-w-0 flex-1 truncate text-left",
            large ? "text-base" : "hidden text-sm lg:inline",
          )}
        >
          {boxText}
        </span>
        <kbd
          aria-hidden
          className={cn(
            "border-border text-muted-foreground rounded-md border px-1.5 font-sans text-xs leading-5 font-bold",
            large ? "inline" : "hidden lg:inline",
          )}
        >
          {apple ? box.labels.shortcutApple : box.labels.shortcut}
        </kbd>
      </button>
      <div
        id={panelId}
        hidden={!open}
        className={cn(
          "bg-surface border-border absolute top-full z-40 mt-2 rounded-lg border p-2 shadow-lg",
          large ? "left-0 w-full" : "right-0 w-[420px] max-w-[calc(100vw-2rem)]",
        )}
      >
        <JumpBox {...box} className="md:w-full" onNavigate={() => setOpen(false)} />
      </div>
    </div>
  );
}
