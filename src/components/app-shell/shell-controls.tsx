"use client";

import { useId, useRef, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, MapPin } from "lucide-react";
import { setCurrentProperty } from "@/core/property-actions";
import { cn } from "@/lib/utils";
import { initialsOf } from "./initials";

/** "navy": on the navy phone header (light text, a translucent pill, turquoise chip). */
export type ShellTone = "default" | "navy";

/* ---------- Property switch ---------- */

/** The one property someone works at (no switch needed): a long name is cut short, in full as a title. */
export function PropertyName({ name, tone = "default" }: { name: string; tone?: ShellTone }) {
  return (
    <p
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-sm",
        tone === "navy" ? "text-sidebar-foreground" : "text-muted-foreground",
      )}
    >
      <MapPin className="size-4 shrink-0" aria-hidden />
      <span className="truncate font-semibold" title={name}>
        {name}
      </span>
    </p>
  );
}

const ALL = "all";

/**
 * The property someone is working in, as a native select (accessible, and it
 * submits without JavaScript). "All properties" is offered only on the overview
 * and only with two or more properties; every other page uses one property.
 */
export function PropertySelect({
  orgSlug,
  current,
  properties,
  label,
  allLabel,
  allInitials,
  scopeAll,
  overviewHref,
  tone = "default",
}: {
  orgSlug: string;
  current: string;
  properties: { id: string; name: string }[];
  label: string;
  allLabel: string;
  allInitials: string;
  scopeAll: boolean;
  overviewHref: string;
  tone?: ShellTone;
}) {
  const navy = tone === "navy";
  const form = useRef<HTMLFormElement>(null);
  // The id is per instance, in case the picker is rendered more than once.
  const selectId = useId();
  const [pending, startTransition] = useTransition();
  const pathname = usePathname();
  const offerAll = properties.length > 1 && pathname === overviewHref;
  const value = offerAll && scopeAll ? ALL : current;
  const shown = value === ALL ? allLabel : (properties.find((p) => p.id === value)?.name ?? "");
  const chip = value === ALL ? allInitials : initialsOf(shown);
  return (
    <form
      ref={form}
      action={(fd) => startTransition(() => setCurrentProperty(fd))}
      aria-busy={pending}
      className="flex min-w-0 items-center gap-2"
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <label htmlFor={selectId} className="sr-only">
        {label}
      </label>
      <div
        className={cn(
          "relative flex h-11 min-w-0 items-center rounded-full border",
          navy
            ? "border-sidebar-foreground/30 bg-sidebar-foreground/10 hover:bg-sidebar-foreground/15"
            : "border-input bg-surface-muted hover:bg-tint md:bg-surface md:hover:bg-surface-muted",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute left-1.5 size-8 items-center justify-center rounded-full text-xs font-extrabold",
            navy
              ? "bg-accent text-accent-foreground flex"
              : "bg-ink text-ink-foreground hidden sm:flex",
          )}
        >
          {chip}
        </span>
        <select
          key={value}
          id={selectId}
          name="propertyId"
          defaultValue={value}
          // A long name is cut short in the box; the title gives it in full.
          title={shown}
          onChange={() => form.current?.requestSubmit()}
          className={cn(
            "h-full max-w-64 min-w-0 cursor-pointer appearance-none truncate rounded-full bg-transparent pr-9 text-sm font-bold",
            // Native options open on a light list: they keep the page's colours.
            navy
              ? "text-sidebar-foreground [&_option]:bg-surface [&_option]:text-foreground pl-12"
              : "text-foreground pl-4 sm:pl-12",
          )}
        >
          {offerAll ? <option value={ALL}>{allLabel}</option> : null}
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <ChevronDown
          className={cn(
            "pointer-events-none absolute right-3 size-3.5",
            navy ? "text-sidebar-foreground" : "text-muted-foreground",
          )}
          aria-hidden
        />
      </div>
      <noscript>
        <button type="submit" className="text-sm underline">
          {label}
        </button>
      </noscript>
    </form>
  );
}
