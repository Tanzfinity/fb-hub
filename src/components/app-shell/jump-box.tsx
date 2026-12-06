"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterPages, type JumpItem } from "./jump-filter";

export type JumpBoxLabels = {
  label: string;
  placeholder: string;
  shortcut: string;
  shortcutApple: string;
  /** "Search everything for “{q}”": a template, filled in here. */
  searchFor: string;
  noPages: string;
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
}: {
  items: JumpItem[];
  searchAction: string;
  labels: JumpBoxLabels;
  className?: string;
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

  const query = q.trim();
  const pages = filterPages(items, query);
  const options: { key: string; label: string; group?: string; href?: string }[] = [
    ...pages.map((p) => ({ key: p.href, label: p.label, group: p.group, href: p.href })),
    ...(query.length >= 2
      ? [{ key: "search", label: labels.searchFor.replace("{q}", query) }]
      : []),
  ];
  const showPopup = open && query.length > 0;
  const expanded = showPopup && options.length > 0;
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
        className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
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
        onFocus={() => setOpen(true)}
        onBlur={close}
        onKeyDown={onKeyDown}
        className="border-border bg-surface placeholder:text-muted-foreground focus-visible:border-primary h-10 w-full rounded-sm border pr-16 pl-10 text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd
        aria-hidden
        className="border-border text-muted-foreground pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-[5px] border px-1.5 font-sans text-[11px] leading-[18px] font-semibold"
      >
        {apple ? labels.shortcutApple : labels.shortcut}
      </kbd>
      <div
        className={cn(
          "bg-surface border-border absolute inset-x-0 top-full z-30 mt-2 rounded-md border p-1 shadow-lg",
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
                "flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-sm px-3 py-2 text-sm",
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
