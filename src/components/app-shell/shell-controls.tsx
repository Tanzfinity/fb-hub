"use client";

import { useId, useRef, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { setCurrentProperty } from "@/core/property-actions";
import { initialsOf } from "./initials";

/* ---------- Property switch ---------- */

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
}: {
  orgSlug: string;
  current: string;
  properties: { id: string; name: string }[];
  label: string;
  allLabel: string;
  allInitials: string;
  scopeAll: boolean;
  overviewHref: string;
}) {
  const form = useRef<HTMLFormElement>(null);
  // Two copies render (phone header, desktop context row), so the id is per instance.
  const selectId = useId();
  const [pending, startTransition] = useTransition();
  const pathname = usePathname();
  const offerAll = properties.length > 1 && pathname === overviewHref;
  const value = offerAll && scopeAll ? ALL : current;
  const chip =
    value === ALL ? allInitials : initialsOf(properties.find((p) => p.id === value)?.name ?? "");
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
      <div className="border-input bg-surface-muted hover:bg-tint lg:bg-surface lg:hover:bg-surface-muted relative flex h-11 min-w-0 items-center rounded-full border">
        <span
          aria-hidden
          className="bg-ink text-ink-foreground pointer-events-none absolute left-1.5 hidden size-8 items-center justify-center rounded-full text-xs font-extrabold sm:flex"
        >
          {chip}
        </span>
        <select
          key={value}
          id={selectId}
          name="propertyId"
          defaultValue={value}
          onChange={() => form.current?.requestSubmit()}
          className="text-foreground h-full max-w-64 min-w-0 cursor-pointer appearance-none truncate rounded-full bg-transparent pr-9 pl-4 text-sm font-bold sm:pl-12"
        >
          {offerAll ? <option value={ALL}>{allLabel}</option> : null}
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <ChevronDown
          className="text-muted-foreground pointer-events-none absolute right-3 size-3.5"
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
