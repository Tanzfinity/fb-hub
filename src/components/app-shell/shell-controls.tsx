"use client";

import { useId, useRef, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, MapPin } from "lucide-react";
import type { ActionResult } from "@/core/action-result";
import { setCurrentProperty } from "@/core/property-actions";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { cn } from "@/lib/utils";
import { initialsOf } from "./initials";

/**
 * "plain": the header's, a plain word (the owner's picture). "phone": the small line under a phone
 * page's title (owner's picture, 27/12/2026).
 */
export type ShellTone = "default" | "plain" | "phone";

const PHONE_LINE =
  "flex max-w-full min-w-0 items-center gap-1 text-[13px] leading-[17px] font-medium";

/* ---------- Property switch ---------- */

/** The one property someone works at (no switch needed): a long name is cut short, in full as a title. */
export function PropertyName({ name, tone = "default" }: { name: string; tone?: ShellTone }) {
  if (tone === "phone")
    return (
      <p className={PHONE_LINE}>
        <span className="truncate" title={name}>
          {name}
        </span>
      </p>
    );
  return (
    <p
      className={cn(
        "flex min-w-0 items-center gap-1.5",
        tone === "plain" ? "h-11 px-2 text-base md:px-2.5" : "text-muted-foreground text-sm",
      )}
    >
      {tone === "plain" ? null : <MapPin className="size-4 shrink-0" aria-hidden />}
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
  /** The Overview's address; null when the person has no Overview (never offers "All"). */
  overviewHref: string | null;
  tone?: ShellTone;
}) {
  const plain = tone === "plain";
  const form = useRef<HTMLFormElement>(null);
  // The id is per instance, in case the picker is rendered more than once.
  const selectId = useId();
  const keep = useKeep();
  const notice = useNotice();
  const [pending, startTransition] = useTransition();
  const pathname = usePathname();
  const offerAll = properties.length > 1 && pathname === overviewHref;
  const value = offerAll && scopeAll ? ALL : current;
  const shown = value === ALL ? allLabel : (properties.find((p) => p.id === value)?.name ?? "");
  const chip = value === ALL ? allInitials : initialsOf(shown);
  const options = (
    <>
      {offerAll ? <option value={ALL}>{allLabel}</option> : null}
      {properties.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </>
  );
  // Only a lost connection gives an answer: the action itself redirects.
  const change = (fd: FormData) =>
    startTransition(async () => {
      const r = await keep<ActionResult | void>(() => setCurrentProperty(fd), { repeatable: true });
      if (r?.message) notice?.(r.message);
    });
  const noScript = (
    <noscript>
      <button type="submit" className="text-sm underline">
        {label}
      </button>
    </noscript>
  );
  if (tone === "phone")
    return (
      // The select covers the whole title (PhoneTitle is its positioned parent), a 44 px target.
      <form ref={form} action={change} aria-busy={pending} className="min-w-0">
        <input type="hidden" name="orgSlug" value={orgSlug} />
        <span aria-hidden className={PHONE_LINE}>
          <span className="truncate">{shown}</span>
          <ChevronDown className="size-3.5 shrink-0" strokeWidth={3} />
        </span>
        <select
          key={value}
          name="propertyId"
          defaultValue={value}
          aria-label={label}
          onChange={() => form.current?.requestSubmit()}
          className="absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0"
        >
          {options}
        </select>
        {noScript}
      </form>
    );
  return (
    <form
      ref={form}
      action={change}
      aria-busy={pending}
      className="flex min-w-0 items-center gap-2"
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <label htmlFor={selectId} className="sr-only">
        {label}
      </label>
      <div
        className={cn(
          "relative flex h-11 min-w-0 items-center",
          !plain && "glass-button rounded-full",
        )}
      >
        {plain ? null : (
          <span
            aria-hidden
            className="bg-ink text-ink-foreground pointer-events-none absolute left-1.5 hidden size-8 items-center justify-center rounded-full text-xs font-extrabold sm:flex"
          >
            {chip}
          </span>
        )}
        <select
          key={value}
          id={selectId}
          name="propertyId"
          defaultValue={value}
          // A long name is cut short in the box; the title gives it in full.
          title={shown}
          onChange={() => form.current?.requestSubmit()}
          className={cn(
            "h-full min-w-0 cursor-pointer appearance-none truncate bg-transparent",
            plain
              ? "field-sizing-content max-w-full rounded-(--radius-button) px-2 text-base font-semibold underline-offset-4 hover:underline md:px-2.5 lg:max-w-64"
              : "text-foreground max-w-64 rounded-full pr-9 pl-4 text-sm font-bold sm:pl-12",
          )}
        >
          {options}
        </select>
        {plain ? null : (
          <ChevronDown
            className="text-muted-foreground pointer-events-none absolute right-3 size-3.5"
            aria-hidden
          />
        )}
      </div>
      {noScript}
    </form>
  );
}
